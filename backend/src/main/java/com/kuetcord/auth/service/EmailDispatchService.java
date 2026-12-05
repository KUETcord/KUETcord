package com.kuetcord.auth.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Dispatches institutional verification and CT Hub notification emails asynchronously
 * so HTTP request threads never block on external mail transport.
 *
 * <p>Uses Mailjet's HTTPS Send API v3.1 (port 443) when configured with a Mailjet host
 * and credentials (avoiding blocked outbound SMTP ports on PaaS free tiers such as Render),
 * and falls back to Spring {@link JavaMailSender} SMTP otherwise (e.g. Mailpit in local dev).
 */
@Slf4j
@Service
public class EmailDispatchService {

    static final URI DEFAULT_MAILJET_SEND_URI = URI.create("https://api.mailjet.com/v3.1/send");
    private static final Duration HTTP_CONNECT_TIMEOUT = Duration.ofSeconds(8);
    private static final Duration HTTP_REQUEST_TIMEOUT = Duration.ofSeconds(10);

    private final JavaMailSender mailSender;
    private final ObjectMapper objectMapper;
    private final String frontendUrl;
    private final String mailFrom;
    private final String mailHost;
    private final String mailUsername;
    private final String mailPassword;
    private final URI mailjetSendUri;
    private final HttpClient httpClient;
    private final Executor dispatchExecutor;
    private final ExecutorService managedExecutor;

    @Autowired
    public EmailDispatchService(
            ObjectProvider<JavaMailSender> mailSenderProvider,
            ObjectMapper objectMapper,
            @Value("${kuetcord.frontend-url:http://localhost:5173}") String frontendUrl,
            @Value("${kuetcord.mail.from:noreply@kuetcord.local}") String mailFrom,
            @Value("${spring.mail.host:localhost}") String mailHost,
            @Value("${spring.mail.username:}") String mailUsername,
            @Value("${spring.mail.password:}") String mailPassword) {
        this(
                mailSenderProvider.getIfAvailable(),
                objectMapper,
                frontendUrl,
                mailFrom,
                mailHost,
                mailUsername,
                mailPassword,
                DEFAULT_MAILJET_SEND_URI,
                createDaemonExecutor()
        );
    }

    EmailDispatchService(
            JavaMailSender mailSender,
            ObjectMapper objectMapper,
            String frontendUrl,
            String mailFrom,
            String mailHost,
            String mailUsername,
            String mailPassword,
            URI mailjetSendUri,
            Executor dispatchExecutor) {
        this.mailSender = mailSender;
        this.objectMapper = objectMapper;
        this.frontendUrl = frontendUrl;
        this.mailFrom = mailFrom;
        this.mailHost = mailHost;
        this.mailUsername = mailUsername;
        this.mailPassword = mailPassword;
        this.mailjetSendUri = mailjetSendUri;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(HTTP_CONNECT_TIMEOUT)
                .build();
        this.dispatchExecutor = dispatchExecutor;
        this.managedExecutor = (dispatchExecutor instanceof ExecutorService execService) ? execService : null;
    }

    private static ExecutorService createDaemonExecutor() {
        AtomicInteger threadCounter = new AtomicInteger(1);
        return Executors.newFixedThreadPool(2, runnable -> {
            Thread thread = new Thread(runnable, "email-dispatch-" + threadCounter.getAndIncrement());
            thread.setDaemon(true);
            return thread;
        });
    }

    @PreDestroy
    public void shutdown() {
        if (managedExecutor == null) {
            return;
        }
        managedExecutor.shutdown();
        try {
            if (!managedExecutor.awaitTermination(5, TimeUnit.SECONDS)) {
                managedExecutor.shutdownNow();
            }
        } catch (InterruptedException ex) {
            managedExecutor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }

    public void sendVerificationEmail(String recipientEmail, String displayName, String rawToken) {
        String verificationLink = frontendUrl + "/verify-email?token=" + rawToken;
        String body = """
                Hello %s,

                Welcome to KUETcord! Please verify your KUET institutional email address using the link below (valid for 15 minutes):

                %s

                If you did not create a KUETcord account, you can safely ignore this message.
                """.formatted(displayName, verificationLink);

        sendEmail(recipientEmail, "Verify your KUETcord institutional email", body);
    }

    public void sendTeacherCtNotificationEmail(String teacherEmail, String teacherName, String subject, String details) {
        String ctHubLink = frontendUrl + "/ct-hub";
        String body = """
                Hello %s,

                %s

                Review and manage this Class Test in KUETcord CT Hub:
                %s
                """.formatted(teacherName, details, ctHubLink);

        sendEmail(teacherEmail, subject, body);
    }

    private void sendEmail(String recipientEmail, String subject, String body) {
        try {
            dispatchExecutor.execute(() -> deliverNow(recipientEmail, subject, body));
        } catch (RejectedExecutionException ex) {
            log.warn("Email dispatch queue rejected [{}] for {}: {}", subject, recipientEmail, ex.getMessage());
        }
    }

    void deliverNow(String recipientEmail, String subject, String body) {
        if (shouldUseMailjetHttps()) {
            sendViaMailjetHttps(recipientEmail, subject, body);
            return;
        }
        sendViaSmtp(recipientEmail, subject, body);
    }

    private boolean shouldUseMailjetHttps() {
        return mailHost != null
                && mailHost.toLowerCase(Locale.ROOT).contains("mailjet.com")
                && mailUsername != null && !mailUsername.isBlank()
                && mailPassword != null && !mailPassword.isBlank();
    }

    private void sendViaMailjetHttps(String recipientEmail, String subject, String body) {
        try {
            Map<String, Object> payload = Map.of(
                    "Messages", List.of(
                            Map.of(
                                    "From", Map.of("Email", mailFrom, "Name", "KUETcord"),
                                    "To", List.of(Map.of("Email", recipientEmail)),
                                    "Subject", subject,
                                    "TextPart", body
                            )
                    )
            );
            String jsonBody = objectMapper.writeValueAsString(payload);
            String basicAuth = Base64.getEncoder()
                    .encodeToString((mailUsername + ":" + mailPassword).getBytes(StandardCharsets.UTF_8));

            HttpRequest request = HttpRequest.newBuilder(mailjetSendUri)
                    .timeout(HTTP_REQUEST_TIMEOUT)
                    .header("Authorization", "Basic " + basicAuth)
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(jsonBody, StandardCharsets.UTF_8))
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            int statusCode = response.statusCode();
            if (statusCode >= 200 && statusCode < 300) {
                log.info("Delivered email [{}] to {} via Mailjet HTTPS API (status={})", subject, recipientEmail, statusCode);
            } else {
                log.warn("Mailjet HTTPS API failed for email [{}] to {} (status={}): {}",
                        subject, recipientEmail, statusCode, response.body());
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            log.warn("Interrupted while delivering email [{}] to {} via Mailjet HTTPS API", subject, recipientEmail);
        } catch (Exception ex) {
            log.warn("Could not deliver email [{}] to {} via Mailjet HTTPS API: {}",
                    subject, recipientEmail, ex.getMessage());
        }
    }

    private void sendViaSmtp(String recipientEmail, String subject, String body) {
        if (mailSender == null) {
            log.info("SMTP transport unavailable; email [{}] logged for {}", subject, recipientEmail);
            return;
        }

        try {
            SimpleMailMessage message = new SimpleMailMessage();
            message.setFrom(mailFrom);
            message.setTo(recipientEmail);
            message.setSubject(subject);
            message.setText(body);
            mailSender.send(message);
        } catch (MailException ex) {
            log.warn("Could not deliver email [{}] to {}: {}", subject, recipientEmail, ex.getMessage());
        }
    }
}
