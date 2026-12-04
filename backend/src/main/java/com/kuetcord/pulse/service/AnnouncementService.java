package com.kuetcord.pulse.service;

import com.kuetcord.auth.model.User;
import com.kuetcord.auth.repository.UserRepository;
import com.kuetcord.common.academic.AcademicActor;
import com.kuetcord.common.academic.YearTerm;
import com.kuetcord.common.dto.UserRefDto;
import com.kuetcord.common.exception.BadRequestException;
import com.kuetcord.common.exception.ResourceNotFoundException;
import com.kuetcord.pulse.model.AnnouncementAuthorRole;
import com.kuetcord.pulse.dto.AnnouncementDto;
import com.kuetcord.pulse.dto.AnnouncementPageDto;
import com.kuetcord.pulse.dto.CreateAnnouncementRequest;
import com.kuetcord.pulse.model.Announcement;
import com.kuetcord.pulse.model.AnnouncementCategory;
import com.kuetcord.pulse.repository.AnnouncementRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Campus Pulse feed: newest first, filterable by category and organization; author names batch-loaded. */
@Service
@RequiredArgsConstructor
@Transactional
public class AnnouncementService {

    static final int MAX_PAGE_SIZE = 50;

    private final AnnouncementRepository announcementRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public AnnouncementPageDto feed(AnnouncementCategory category, String organization, int page, int size) {
        return feed(category, organization, null, null, null, page, size);
    }

    /** {@code department} / {@code yearTerm} / {@code batch} scope the feed to a reader's batch ("My Batch"). */
    @Transactional(readOnly = true)
    public AnnouncementPageDto feed(AnnouncementCategory category, String organization, String department,
                                    String yearTerm, String batch, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
        Page<Announcement> result = announcementRepository.findAll(
                AnnouncementRepository.matching(category, organization, department,
                        YearTerm.normalizeNullable(yearTerm), batch),
                PageRequest.of(safePage, safeSize, Sort.by(Sort.Order.desc("publishedAt"), Sort.Order.desc("id"))));

        // One query for every author on the page, not one per card.
        Map<Long, String> authorNames = userRepository.findAllById(result.getContent().stream()
                        .map(Announcement::getAuthorId).distinct().toList())
                .stream().collect(Collectors.toMap(User::getId, User::getDisplayName));

        List<AnnouncementDto> items = result.getContent().stream()
                .map(announcement -> toDto(announcement, authorNames::get))
                .toList();
        return new AnnouncementPageDto(items, safePage, safeSize, result.getTotalElements(), result.getTotalPages());
    }

    @Transactional(readOnly = true)
    public AnnouncementDto get(Long id) {
        Announcement announcement = announcementRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Announcement not found"));
        return toDto(announcement, this::displayName);
    }

    /**
     * Staff (teacher, moderator, admin) may target any Year-Term / department / batch or everyone.
     * A CR posts batch-scoped notices only: the Year-Term is required, the department defaults to and must
     * be the CR's own (403 otherwise), and the notice carries the CR badge.
     */
    public AnnouncementDto publish(Long authorId, CreateAnnouncementRequest request) {
        User author = userRepository.findById(authorId)
                .orElseThrow(() -> new ResourceNotFoundException("User not found"));
        AcademicActor actor = AcademicActor.of(author);

        String yearTerm = YearTerm.normalizeNullable(request.targetYearTerm());
        String department = blankToNull(request.targetDepartment());
        department = department == null ? null : department.toUpperCase(Locale.ROOT);
        AnnouncementAuthorRole role = AnnouncementAuthorRole.STAFF;

        if (actor.crOnly()) {
            role = AnnouncementAuthorRole.CR;
            if (department == null) {
                department = actor.department();
            }
            actor.requireMayTarget(department, "notices");
            if (yearTerm == null) {
                throw new BadRequestException("A CR notice must name the Year-Term it is for (1-1 .. 4-2)");
            }
        }

        Announcement saved = announcementRepository.saveAndFlush(Announcement.builder()
                .organization(request.organization().strip())
                .category(request.category())
                .title(request.title().strip())
                .body(request.body().strip())
                .sourceUrl(blankToNull(request.sourceUrl()))
                .authorId(authorId)
                .authorRole(role)
                .targetDepartment(department)
                .targetYearTerm(yearTerm)
                .targetBatch(blankToNull(request.targetBatch()))
                .build());
        return toDto(saved, this::displayName);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private String displayName(Long userId) {
        return userRepository.findById(userId).map(User::getDisplayName).orElse(null);
    }

    private static AnnouncementDto toDto(Announcement announcement, Function<Long, String> nameLookup) {
        return new AnnouncementDto(
                announcement.getId(),
                announcement.getOrganization(),
                announcement.getCategory(),
                announcement.getTitle(),
                announcement.getBody(),
                announcement.getSourceUrl(),
                announcement.getPublishedAt(),
                UserRefDto.of(announcement.getAuthorId(), nameLookup.apply(announcement.getAuthorId())),
                announcement.getAuthorRole(),
                announcement.getTargetDepartment(),
                announcement.getTargetYearTerm(),
                announcement.getTargetBatch());
    }
}
