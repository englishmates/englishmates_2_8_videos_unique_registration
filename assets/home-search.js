(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    const form = document.getElementById('homeGlobalSearch');
    const input = document.getElementById('homeSearchInput');
    const panel = document.getElementById('homeSearchResults');
    if (!form || !input || !panel || !window.Englishmates) return;

    const quickLinks = [
      { title: 'Browse all courses', type: 'Courses', href: './courses.html', keywords: 'course catalog programs' },
      { title: 'Board Exams', type: 'Learning section', href: './courses.html?section=board-exam-prep', keywords: 'board exam cbse icse school exams' },
      { title: 'Recorded courses', type: 'Course format', href: './courses.html?mode=recorded', keywords: 'recorded video self paced' },
      { title: 'Online courses', type: 'Course format', href: './courses.html?mode=online', keywords: 'online live virtual' },
      { title: 'Offline courses', type: 'Course format', href: './courses.html?mode=offline', keywords: 'offline classroom in person' },
      { title: 'Practice with a Partner', type: 'Practice', href: './calling-community.html', keywords: 'practice partner calling community speaking one to one' },
      { title: 'Play Quiz', type: 'Practice', href: './community-profile.html?activity=quiz', keywords: 'quiz challenge score game' },
      { title: 'Create a Room', type: 'Practice', href: './community-profile.html?activity=room', keywords: 'room group conversation' },
      { title: 'Find a Tutor', type: 'Tutors', href: '#tutor-preview', keywords: 'teacher tutor instructor' }
    ];
    let courses = [];
    let sections = [];
    let tutors = [];
    let dataReady = false;
    let activeIndex = -1;
    let lastEntries = [];

    const clean = value => String(value == null ? '' : value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const sectionLink = id => './courses.html?section=' + encodeURIComponent(String(id || ''));

    function courseEntry(course) {
      const mode = String(course.courseMode || '').toLowerCase();
      const text = [course.title, course.category, course.level, course.courseTier, course.programSectionId,
        course.instructorName, course.shortDescription, course.description, mode].filter(Boolean).join(' ');
      return {
        title: course.title || course.name || 'Englishmates course',
        type: [mode ? mode[0].toUpperCase() + mode.slice(1) : '', 'course'].filter(Boolean).join(' '),
        href: './course-details.html?id=' + encodeURIComponent(course.id),
        keywords: text
      };
    }

    function getEntries(term) {
      const needle = clean(term);
      if (!needle) {
        const popular = courses.filter(course => course.status === 'published').slice(0, 3).map(courseEntry);
        return [quickLinks[0], quickLinks[1], quickLinks[2], quickLinks[3], quickLinks[4], quickLinks[5], quickLinks[6], quickLinks[8]];
      }
      const entries = [];
      const add = entry => {
        const title = clean(entry.title);
        const searchable = clean([entry.title, entry.keywords, entry.type].join(' '));
        if (!searchable.includes(needle) && !needle.split(' ').every(part => searchable.includes(part))) return;
        const score = title.startsWith(needle) ? 4 : title.includes(needle) ? 3 : searchable.includes(needle) ? 2 : 1;
        entries.push({ ...entry, score });
      };
      quickLinks.forEach(add);
      sections.forEach(section => add({
        title: section.title || section.name || 'Learning section',
        type: 'Learning section',
        href: sectionLink(section.id),
        keywords: [section.id, section.description, 'course section learning area'].join(' ')
      }));
      courses.filter(course => course.status === 'published').forEach(course => add(courseEntry(course)));
      tutors.forEach(tutor => add({
        title: tutor.name || 'Englishmates tutor',
        type: 'Approved tutor',
        href: '#publicTutor-' + encodeURIComponent(tutor.id),
        keywords: [tutor.subjects, tutor.experience, tutor.bio, 'teacher instructor tutor'].join(' ')
      }));
      const unique = new Map();
      entries.sort((a, b) => b.score - a.score).forEach(entry => {
        const key = entry.type + '|' + entry.title + '|' + entry.href;
        if (!unique.has(key)) unique.set(key, entry);
      });
      return Array.from(unique.values()).slice(0, 8);
    }

    function closeResults() {
      panel.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      activeIndex = -1;
    }

    function render() {
      lastEntries = getEntries(input.value);
      activeIndex = -1;
      panel.replaceChildren();
      if (!lastEntries.length) {
        const empty = document.createElement('div');
        empty.setAttribute('role', 'option');
        empty.setAttribute('aria-disabled', 'true');
        empty.className = 'em-search-empty';
        empty.textContent = dataReady ? 'No matching courses, sections or tutors. Try a shorter search.' : 'Loading public courses and tutors…';
        panel.appendChild(empty);
      } else {
        lastEntries.forEach((entry, index) => {
          const link = document.createElement('a');
          link.href = entry.href;
          link.id = 'homeSearchOption' + index;
          link.setAttribute('role', 'option');
          link.setAttribute('aria-selected', 'false');
          link.dataset.searchIndex = String(index);
          link.className = 'em-search-result';
          const marker = document.createElement('span');
          marker.className = 'em-search-result-mark';
          marker.setAttribute('aria-hidden', 'true');
          marker.textContent = entry.type.toLowerCase().includes('tutor') ? 'T' : entry.type.toLowerCase().includes('practice') ? '↗' : entry.type.toLowerCase().includes('section') ? '✦' : '⌕';
          const copy = document.createElement('span');
          copy.className = 'em-search-result-copy';
          const title = document.createElement('strong');
          title.textContent = entry.title;
          const kind = document.createElement('small');
          kind.textContent = entry.type;
          copy.append(title, kind);
          const arrow = document.createElement('span');
          arrow.className = 'em-search-result-arrow';
          arrow.setAttribute('aria-hidden', 'true');
          arrow.textContent = '→';
          link.append(marker, copy, arrow);
          panel.appendChild(link);
        });
      }
      panel.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      input.removeAttribute('aria-activedescendant');
    }

    function setActive(next) {
      const links = Array.from(panel.querySelectorAll('[data-search-index]'));
      if (!links.length) return;
      activeIndex = (next + links.length) % links.length;
      links.forEach((link, index) => {
        const active = index === activeIndex;
        link.setAttribute('aria-selected', String(active));
        link.classList.toggle('is-active', active);
      });
      input.setAttribute('aria-activedescendant', links[activeIndex].id);
    }

    input.addEventListener('focus', render);
    input.addEventListener('input', render);
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') { closeResults(); return; }
      if (event.key === 'ArrowDown' && !panel.hidden) { event.preventDefault(); setActive(activeIndex + 1); }
      else if (event.key === 'ArrowUp' && !panel.hidden) { event.preventDefault(); setActive(activeIndex < 0 ? lastEntries.length - 1 : activeIndex - 1); }
      else if (event.key === 'Enter' && !panel.hidden) {
        const links = panel.querySelectorAll('[data-search-index]');
        if (links.length) { event.preventDefault(); links[activeIndex >= 0 ? activeIndex : 0].click(); }
      }
    });
    panel.addEventListener('pointerover', event => {
      const link = event.target.closest('[data-search-index]');
      if (link) setActive(Number(link.dataset.searchIndex));
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (panel.hidden) render();
      else {
        const links = panel.querySelectorAll('[data-search-index]');
        if (links.length) links[activeIndex >= 0 ? activeIndex : 0].click();
      }
    });
    document.addEventListener('pointerdown', event => { if (!form.contains(event.target)) closeResults(); });
    panel.addEventListener('click', event => {
      const link = event.target.closest('a');
      if (!link) return;
      if (link.getAttribute('href')?.startsWith('#publicTutor-')) {
        event.preventDefault();
        const targetId = decodeURIComponent(link.getAttribute('href').slice(1));
        history.replaceState(null, '', '#' + encodeURIComponent(targetId));
        let attempts = 0;
        const scrollToTutor = () => {
          const target = document.getElementById(targetId);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
          else if (++attempts < 20) window.setTimeout(scrollToTutor, 150);
        };
        scrollToTutor();
      }
      closeResults();
    });

    let coursesReady = false;
    let tutorsReady = false;
    function refreshDataState() {
      dataReady = coursesReady && tutorsReady;
      if (!panel.hidden) render();
    }
    window.addEventListener('em:public-courses', event => {
      const payload = event.detail || {};
      courses = Array.isArray(payload.courses) ? payload.courses : [];
      sections = Array.isArray(payload.sections) ? payload.sections : [];
      coursesReady = true;
      refreshDataState();
    });
    window.addEventListener('em:public-tutors', event => {
      tutors = Array.isArray(event.detail) ? event.detail : [];
      tutorsReady = true;
      refreshDataState();
    });
  });
}());
