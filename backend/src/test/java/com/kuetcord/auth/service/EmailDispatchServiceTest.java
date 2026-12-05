package com.kuetcord.auth.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class EmailDispatchServiceTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    @DisplayName("Local SMTP path dispatches verification email via JavaMailSender with configured sender and link")
    void shouldSendVerificationEmailViaSmtpWhenHostIsLocalhost() {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        EmailDispatchService service = new EmailDispatchService(
                mailSender,
                objectMapper,
                "https://kuetcord.vercel.app",
                "noreply@kuetcord.local",
                "localhost",
                "",
                "",
                EmailDispatchService.DEFAULT_MAILJET_SEND_URI,
                Runnable::run
        );

        service.sendVerificationEmail("2007001@stud.kuet.ac.bd", "Rahim Ahmed", "tok-123");

        ArgumentCaptor<SimpleMailMessage> captor = ArgumentCaptor.forClass(SimpleMailMessage.class);
        verify(mailSender).send(captor.capture());

        SimpleMailMessage sent = captor.getValue();
        assertThat(sent.getFrom()).isEqualTo("noreply@kuetcord.local");
        assertThat(sent.getTo()).containsExactly("2007001@stud.kuet.ac.bd");
        assertThat(sent.getSubject()).isEqualTo("Verify your KUETcord institutional email");
        assertThat(sent.getText())
                .contains("Hello Rahim Ahmed,")
                .contains("https://kuetcord.vercel.app/verify-email?token=tok-123");
    }

    @Test
    @DisplayName("Mailjet HTTPS path sends Basic Auth POST with valid Mailjet v3.1 JSON payload")
    void shouldSendViaMailjetHttpsApiWhenMailjetHostAndCredentialsConfigured() throws IOException {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        AtomicReference<String> capturedMethod = new AtomicReference<>();
        AtomicReference<String> capturedAuth = new AtomicReference<>();
        AtomicReference<String> capturedContentType = new AtomicReference<>();
        AtomicReference<String> capturedBody = new AtomicReference<>();

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v3.1/send", exchange -> {
            capturedMethod.set(exchange.getRequestMethod());
            capturedAuth.set(exchange.getRequestHeaders().getFirst("Authorization"));
            capturedContentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
            capturedBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] responseBytes = "{\"Messages\":[{\"Status\":\"success\"}]}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, responseBytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(responseBytes);
            }
        });
        server.start();

        try {
            URI localMailjetUri = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v3.1/send");
            EmailDispatchService service = new EmailDispatchService(
                    mailSender,
                    objectMapper,
                    "https://kuetcord.vercel.app",
                    "kuetcord@example.com",
                    "in-v3.mailjet.com",
                    "mj-api-key",
                    "mj-secret-key",
                    localMailjetUri,
                    Runnable::run
            );

            service.sendVerificationEmail("2007001@stud.kuet.ac.bd", "Rahim Ahmed", "tok-xyz");

            verify(mailSender, never()).send(any(SimpleMailMessage.class));
            assertThat(capturedMethod.get()).isEqualTo("POST");
            String expectedAuth = "Basic " + Base64.getEncoder()
                    .encodeToString("mj-api-key:mj-secret-key".getBytes(StandardCharsets.UTF_8));
            assertThat(capturedAuth.get()).isEqualTo(expectedAuth);
            assertThat(capturedContentType.get()).isEqualTo("application/json");

            JsonNode root = objectMapper.readTree(capturedBody.get());
            JsonNode msg = root.path("Messages").get(0);
            assertThat(msg.path("From").path("Email").asText()).isEqualTo("kuetcord@example.com");
            assertThat(msg.path("From").path("Name").asText()).isEqualTo("KUETcord");
            assertThat(msg.path("To").get(0).path("Email").asText()).isEqualTo("2007001@stud.kuet.ac.bd");
            assertThat(msg.path("Subject").asText()).isEqualTo("Verify your KUETcord institutional email");
            assertThat(msg.path("TextPart").asText())
                    .contains("https://kuetcord.vercel.app/verify-email?token=tok-xyz");
        } finally {
            server.stop(0);
        }
    }

    @Test
    @DisplayName("Gracefully handles Mailjet 401 and JavaMailSender MailSendException without throwing")
    void shouldHandleMailjet401AndSmtpFailureGracefully() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v3.1/send", exchange -> {
            byte[] responseBytes = "{\"ErrorMessage\":\"Unauthorized\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(401, responseBytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(responseBytes);
            }
        });
        server.start();

        try {
            URI localMailjetUri = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/v3.1/send");
            EmailDispatchService mailjetService = new EmailDispatchService(
                    null,
                    objectMapper,
                    "https://kuetcord.vercel.app",
                    "kuetcord@example.com",
                    "in-v3.mailjet.com",
                    "bad-key",
                    "bad-secret",
                    localMailjetUri,
                    Runnable::run
            );

            assertThatCode(() -> mailjetService.sendVerificationEmail(
                    "2007001@stud.kuet.ac.bd", "Rahim Ahmed", "tok-401"))
                    .doesNotThrowAnyException();
        } finally {
            server.stop(0);
        }

        JavaMailSender failingMailSender = mock(JavaMailSender.class);
        doThrow(new MailSendException("SMTP connection timed out"))
                .when(failingMailSender).send(any(SimpleMailMessage.class));

        EmailDispatchService smtpService = new EmailDispatchService(
                failingMailSender,
                objectMapper,
                "https://kuetcord.vercel.app",
                "noreply@kuetcord.local",
                "localhost",
                "",
                "",
                EmailDispatchService.DEFAULT_MAILJET_SEND_URI,
                Runnable::run
        );

        assertThatCode(() -> smtpService.sendTeacherCtNotificationEmail(
                "teacher@cse.kuet.ac.bd", "Dr. Rahman", "CT-1 Scheduled", "Syllabus updated."))
                .doesNotThrowAnyException();
    }
}
