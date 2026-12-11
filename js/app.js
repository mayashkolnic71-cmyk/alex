/* ==========================================================================
   Balance & Harmony — Integrative Holistic Therapy & Coaching App Logic
   ========================================================================== */

(function () {
  let state = null;
  let currentLang = "he";
  let editMode = false;
  let currentMediaFilter = "all";
  let currentReviewStarFilter = "all";
  let activeMediaType = "image";
  let pendingUploadedMediaRef = "";
  let pendingUploadedMediaPreviewUrl = "";
  let selectedReviewStars = 5;
  let pendingPhotoSwapTarget = null;
  let helpfulVotedIds = new Set();
  let toastTimer = null;

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */
  function t(key) {
    const dict = window.SITE_I18N[currentLang] || window.SITE_I18N.he;
    return dict[key] !== undefined ? dict[key] : key;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(message) {
    const el = document.getElementById("toastEl");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3100);
  }

  function parseVideoEmbed(url) {
    if (!url || typeof url !== "string") return null;
    const trimmed = url.trim();

    // YouTube standard, shorts, embed, youtu.be
    const ytMatch = trimmed.match(
      /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
    );
    if (ytMatch) {
      return {
        kind: "iframe",
        embedUrl: `https://www.youtube.com/embed/${ytMatch[1]}?rel=0`
      };
    }

    // Vimeo
    const vimeoMatch = trimmed.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch) {
      return {
        kind: "iframe",
        embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}`
      };
    }

    return { kind: "video", src: trimmed };
  }

  function renderStarsHtml(rating) {
    const rounded = Math.round(rating);
    let html = "";
    for (let i = 1; i <= 5; i++) {
      html += i <= rounded ? "<span>★</span>" : '<span class="star-empty">★</span>';
    }
    return html;
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  /* ------------------------------------------------------------------------
     Initialization
     ------------------------------------------------------------------------ */
  async function init() {
    state = await window.SiteStorage.loadState();
    if (state.lang && window.SITE_I18N[state.lang]) {
      currentLang = state.lang;
    }

    try {
      const voted = JSON.parse(localStorage.getItem("bh_helpful_votes") || "[]");
      helpfulVotedIds = new Set(voted);
    } catch (e) {}

    setupEditableListeners();
    setupFileInputs();
    setupDropzone();
    setupModalBackdropClose();

    const urlInputEl = document.getElementById("mediaItemUrl");
    if (urlInputEl) {
      urlInputEl.addEventListener("input", () => {
        if (urlInputEl.value.trim()) {
          pendingUploadedMediaRef = "";
          const prev = document.getElementById("mediaUploadPreview");
          if (prev) {
            prev.innerHTML = "";
            prev.style.display = "none";
          }
        }
      });
    }

    applyLanguage(currentLang, false, false);
    await renderHeroAndAboutImages();
    await renderMediaGallery();
    renderReviews();
    renderLocation();
  }

  /* ------------------------------------------------------------------------
     Language & Inline Editable Text Engine
     ------------------------------------------------------------------------ */
  function applyLanguage(lang, persist = true, renderDynamic = true) {
    currentLang = window.SITE_I18N[lang] ? lang : "he";
    const dict = window.SITE_I18N[currentLang];

    document.documentElement.lang = currentLang;
    document.documentElement.dir = dict.dir;
    document.title = dict.pageTitle;

    document.querySelectorAll(".lang-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.lang === currentLang);
    });

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      const editKey = el.getAttribute("data-editable");
      const overrideKey = editKey ? `${currentLang}:${editKey}` : null;

      if (overrideKey && state && state.textOverrides && state.textOverrides[overrideKey] !== undefined) {
        el.textContent = state.textOverrides[overrideKey];
      } else if (dict[key] !== undefined) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (dict[key] !== undefined) {
        el.placeholder = dict[key];
      }
    });

    updateEditToggleButtonText();
    updateStarCaption(selectedReviewStars);
    if (renderDynamic) {
      renderMediaGallery();
      renderReviews();
    }

    if (persist && state) {
      state.lang = currentLang;
      window.SiteStorage.saveState(state);
    }
  }

  window.setLanguage = function (lang) {
    applyLanguage(lang, true);
  };

  function setupEditableListeners() {
    document.querySelectorAll("[data-editable]").forEach((el) => {
      el.addEventListener("blur", async () => {
        if (!editMode || !state) return;
        const editKey = el.getAttribute("data-editable");
        const cleanVal = el.textContent.trim();
        if (!cleanVal) return;
        state.textOverrides[`${currentLang}:${editKey}`] = cleanVal;
        await window.SiteStorage.saveState(state);
        showToast(t("toastSaved"));
      });

      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !el.matches("p, li")) {
          e.preventDefault();
          el.blur();
        }
      });
    });
  }

  function updateEditToggleButtonText() {
    const label = document.getElementById("editToggleLabel");
    if (label) {
      label.textContent = editMode ? t("editModeActiveBtn") : t("editModeBtn");
    }
  }

  window.toggleEditMode = function () {
    editMode = !editMode;
    document.body.classList.toggle("edit-mode", editMode);

    document.querySelectorAll("[data-editable]").forEach((el) => {
      el.setAttribute("contenteditable", editMode ? "true" : "false");
    });

    updateEditToggleButtonText();
    renderMediaGallery();
    renderReviews();
  };

  window.toggleMobileMenu = function () {
    document.getElementById("navLinks")?.classList.toggle("open");
  };

  /* ------------------------------------------------------------------------
     Hero & About Images (Swappable in Edit Mode)
     ------------------------------------------------------------------------ */
  async function renderHeroAndAboutImages() {
    const heroEl = document.getElementById("heroImageEl");
    const aboutEl = document.getElementById("aboutImageEl");
    if (heroEl && state.heroImage) {
      heroEl.src = await window.SiteStorage.resolveMediaUrl(state.heroImage);
    }
    if (aboutEl && state.aboutImage) {
      aboutEl.src = await window.SiteStorage.resolveMediaUrl(state.aboutImage);
    }
  }

  window.triggerPhotoSwap = function (target) {
    pendingPhotoSwapTarget = target;
    const input = document.getElementById("photoSwapInput");
    input.value = "";
    input.click();
  };

  function setupFileInputs() {
    const photoInput = document.getElementById("photoSwapInput");
    if (photoInput) {
      photoInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file || !pendingPhotoSwapTarget) return;
        const stored = await window.SiteStorage.saveFileBlob(file);
        if (pendingPhotoSwapTarget === "hero") {
          await window.SiteStorage.deleteBlobIfStored(state.heroImage);
          state.heroImage = stored.ref;
        } else if (pendingPhotoSwapTarget === "about") {
          await window.SiteStorage.deleteBlobIfStored(state.aboutImage);
          state.aboutImage = stored.ref;
        }
        await window.SiteStorage.saveState(state);
        await renderHeroAndAboutImages();
        showToast(t("toastSaved"));
      });
    }

    const importInput = document.getElementById("importBackupInput");
    if (importInput) {
      importInput.addEventListener("change", async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          const parsed = JSON.parse(text);
          state = await window.SiteStorage.importBackup(parsed);
          applyLanguage(state.lang || currentLang, false);
          await renderHeroAndAboutImages();
          await renderMediaGallery();
          renderReviews();
          renderLocation();
          showToast(t("toastBackupImported"));
        } catch (err) {
          showToast(t("toastBackupInvalid"));
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     Media Gallery & Content Studio (Photos, Videos, Articles)
     ------------------------------------------------------------------------ */
  window.setMediaFilter = function (filter) {
    currentMediaFilter = filter;
    document.querySelectorAll("#mediaFilterPills .filter-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === filter);
    });
    renderMediaGallery();
  };

  async function renderMediaGallery() {
    const grid = document.getElementById("mediaGrid");
    if (!grid || !state) return;

    const items = state.mediaItems.filter((item) =>
      currentMediaFilter === "all" ? true : item.type === currentMediaFilter
    );

    if (items.length === 0) {
      grid.innerHTML = `
        <div class="empty-state">
          <h3 style="margin-bottom:8px; color:var(--primary-dark);">${escapeHtml(t("mediaEmptyTitle"))}</h3>
          <p style="margin-bottom:16px;">${escapeHtml(t("mediaEmptyDesc"))}</p>
          <button type="button" class="btn-primary" onclick="openMediaModal()">${escapeHtml(t("mediaAddCta"))}</button>
        </div>
      `;
      return;
    }

    const cardsHtml = await Promise.all(
      items.map(async (item) => {
        const resolvedUrl = item.src ? await window.SiteStorage.resolveMediaUrl(item.src) : "";
        let mediaBlock = "";

        if (item.type === "image" && resolvedUrl) {
          mediaBlock = `
            <div class="media-thumb" onclick="openLightbox('${escapeHtml(item.id)}')">
              <img src="${escapeHtml(resolvedUrl)}" alt="${escapeHtml(item.title)}" loading="lazy" />
              <span class="media-type-badge">📷 ${escapeHtml(t("filterImage"))}</span>
            </div>
          `;
        } else if (item.type === "video" && resolvedUrl) {
          const parsed = parseVideoEmbed(resolvedUrl);
          if (parsed && parsed.kind === "iframe") {
            mediaBlock = `
              <div class="media-thumb">
                <iframe src="${escapeHtml(parsed.embedUrl)}" title="${escapeHtml(item.title)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe>
                <span class="media-type-badge">🎬 ${escapeHtml(t("filterVideo"))}</span>
              </div>
            `;
          } else {
            mediaBlock = `
              <div class="media-thumb">
                <video src="${escapeHtml(resolvedUrl)}" controls preload="metadata"></video>
                <span class="media-type-badge">🎬 ${escapeHtml(t("filterVideo"))}</span>
              </div>
            `;
          }
        } else {
          mediaBlock = `
            <div class="media-text-banner">
              <span style="font-size:1.5rem;" aria-hidden="true">📝</span>
              <span class="media-tag">${escapeHtml(item.tag || t("filterText"))}</span>
            </div>
          `;
        }

        const idxInFull = state.mediaItems.findIndex((m) => m.id === item.id);

        return `
          <article class="media-card">
            ${mediaBlock}
            <div class="media-card-body">
              <div class="media-meta">
                <span class="media-tag">${escapeHtml(item.tag || t("brand"))}</span>
                <span>${escapeHtml(item.createdAt || "")}</span>
              </div>
              <h3>${escapeHtml(item.title)}</h3>
              <p>${escapeHtml(item.body)}</p>
              <div class="media-card-footer">
                <button type="button" class="card-link-btn" onclick="openLightbox('${escapeHtml(item.id)}')">${escapeHtml(t("mediaViewBtn"))} →</button>
                <div class="card-edit-actions">
                  ${idxInFull > 0 ? `<button type="button" class="mini-btn" onclick="moveMediaItem('${escapeHtml(item.id)}', -1)" title="Move up">↑</button>` : ""}
                  ${idxInFull < state.mediaItems.length - 1 ? `<button type="button" class="mini-btn" onclick="moveMediaItem('${escapeHtml(item.id)}', 1)" title="Move down">↓</button>` : ""}
                  <button type="button" class="mini-btn" onclick="openMediaModal('${escapeHtml(item.id)}')">${escapeHtml(t("mediaEditBtn"))}</button>
                  <button type="button" class="mini-btn danger" onclick="deleteMediaItem('${escapeHtml(item.id)}')">${escapeHtml(t("mediaDeleteBtn"))}</button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
    );

    grid.innerHTML = cardsHtml.join("");
  }

  window.selectMediaType = function (type) {
    activeMediaType = type;
    document.querySelectorAll("#mediaTypeTabs .type-tab-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.type === type);
    });
    const sourceGroup = document.getElementById("mediaSourceGroup");
    const fileInput = document.getElementById("mediaFileInput");
    if (sourceGroup) {
      sourceGroup.style.display = type === "text" ? "none" : "block";
    }
    if (fileInput) {
      fileInput.accept = type === "video" ? "video/*" : "image/*";
    }
  };

  window.openMediaModal = async function (editId = null) {
    const form = document.getElementById("mediaForm");
    form.reset();
    pendingUploadedMediaRef = "";
    pendingUploadedMediaPreviewUrl = "";
    const preview = document.getElementById("mediaUploadPreview");
    preview.innerHTML = "";
    preview.style.display = "none";

    document.getElementById("mediaEditId").value = editId || "";
    const titleEl = document.getElementById("mediaModalTitleEl");

    if (editId) {
      const item = state.mediaItems.find((m) => m.id === editId);
      if (item) {
        titleEl.textContent = t("mediaModalEditTitle");
        selectMediaType(item.type);
        document.getElementById("mediaItemTitle").value = item.title || "";
        document.getElementById("mediaItemTag").value = item.tag || "";
        document.getElementById("mediaItemBody").value = item.body || "";

        if (item.src && item.src.startsWith("idb://")) {
          pendingUploadedMediaRef = item.src;
          const resolved = await window.SiteStorage.resolveMediaUrl(item.src);
          showUploadPreview(resolved, item.type);
        } else if (item.src) {
          document.getElementById("mediaItemUrl").value = item.src;
        }
      }
    } else {
      titleEl.textContent = t("mediaModalAddTitle");
      selectMediaType("image");
    }

    openModal("mediaModal");
  };

  function showUploadPreview(url, type) {
    const preview = document.getElementById("mediaUploadPreview");
    if (!url) return;
    preview.style.display = "block";
    if (type === "video") {
      preview.innerHTML = `<video src="${escapeHtml(url)}" controls></video>`;
    } else {
      preview.innerHTML = `<img src="${escapeHtml(url)}" alt="Preview" />`;
    }
  }

  window.handleMediaFileSelect = async function (file) {
    if (!file) return;
    if (file.type.startsWith("video/")) {
      selectMediaType("video");
    } else if (file.type.startsWith("image/")) {
      selectMediaType("image");
    }
    const stored = await window.SiteStorage.saveFileBlob(file);
    pendingUploadedMediaRef = stored.ref;
    pendingUploadedMediaPreviewUrl = stored.url;
    document.getElementById("mediaItemUrl").value = "";
    showUploadPreview(stored.url, activeMediaType);
  };

  function setupDropzone() {
    const dz = document.getElementById("mediaDropzone");
    if (!dz) return;

    ["dragenter", "dragover"].forEach((evt) => {
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        dz.classList.add("dragover");
      });
    });

    ["dragleave", "drop"].forEach((evt) => {
      dz.addEventListener(evt, (e) => {
        e.preventDefault();
        dz.classList.remove("dragover");
      });
    });

    dz.addEventListener("drop", (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) window.handleMediaFileSelect(file);
    });
  }

  window.saveMediaItem = async function (e) {
    e.preventDefault();
    const editId = document.getElementById("mediaEditId").value.trim();
    const title = document.getElementById("mediaItemTitle").value.trim();
    const tag = document.getElementById("mediaItemTag").value.trim();
    const body = document.getElementById("mediaItemBody").value.trim();
    const urlInput = document.getElementById("mediaItemUrl").value.trim();

    if (!title || !body) return;

    const finalSrc = activeMediaType === "text" ? "" : (pendingUploadedMediaRef || urlInput);

    if (editId) {
      const idx = state.mediaItems.findIndex((m) => m.id === editId);
      if (idx !== -1) {
        state.mediaItems[idx] = {
          ...state.mediaItems[idx],
          type: activeMediaType,
          title,
          tag,
          body,
          src: finalSrc
        };
      }
      showToast(t("toastMediaUpdated"));
    } else {
      state.mediaItems.unshift({
        id: "media_" + Date.now(),
        type: activeMediaType,
        title,
        tag: tag || (activeMediaType === "video" ? t("filterVideo") : activeMediaType === "image" ? t("filterImage") : t("filterText")),
        body,
        src: finalSrc,
        createdAt: todayIso()
      });
      showToast(t("toastMediaAdded"));
    }

    await window.SiteStorage.saveState(state);
    closeModal("mediaModal");
    await renderMediaGallery();
  };

  window.moveMediaItem = async function (id, delta) {
    const idx = state.mediaItems.findIndex((m) => m.id === id);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= state.mediaItems.length) return;
    const [moved] = state.mediaItems.splice(idx, 1);
    state.mediaItems.splice(target, 0, moved);
    await window.SiteStorage.saveState(state);
    await renderMediaGallery();
  };

  window.deleteMediaItem = async function (id) {
    if (!confirm(t("confirmDeleteMedia"))) return;
    const item = state.mediaItems.find((m) => m.id === id);
    if (item && item.src) {
      await window.SiteStorage.deleteBlobIfStored(item.src);
    }
    state.mediaItems = state.mediaItems.filter((m) => m.id !== id);
    await window.SiteStorage.saveState(state);
    await renderMediaGallery();
    showToast(t("toastMediaDeleted"));
  };

  /* Lightbox Viewer */
  window.openLightbox = async function (id) {
    const item = state.mediaItems.find((m) => m.id === id);
    if (!item) return;

    document.getElementById("lightboxTitle").textContent = item.title;
    document.getElementById("lightboxTag").textContent = item.tag || "";
    document.getElementById("lightboxDate").textContent = item.createdAt || "";
    document.getElementById("lightboxBody").textContent = item.body || "";

    const slot = document.getElementById("lightboxMediaSlot");
    slot.innerHTML = "";

    if (item.src && item.type !== "text") {
      const resolved = await window.SiteStorage.resolveMediaUrl(item.src);
      if (item.type === "image") {
        slot.innerHTML = `<div class="lightbox-media-container"><img src="${escapeHtml(resolved)}" alt="${escapeHtml(item.title)}" /></div>`;
      } else if (item.type === "video") {
        const parsed = parseVideoEmbed(resolved);
        if (parsed && parsed.kind === "iframe") {
          slot.innerHTML = `<div class="lightbox-media-container"><iframe src="${escapeHtml(parsed.embedUrl)}" allowfullscreen></iframe></div>`;
        } else {
          slot.innerHTML = `<div class="lightbox-media-container"><video src="${escapeHtml(resolved)}" controls autoplay></video></div>`;
        }
      }
    }

    openModal("lightboxModal");
  };

  window.closeLightbox = function () {
    document.getElementById("lightboxMediaSlot").innerHTML = "";
    closeModal("lightboxModal");
  };

  /* ------------------------------------------------------------------------
     Patient Reviews & Google-Style Linear Star Ratings
     ------------------------------------------------------------------------ */
  window.setReviewStarFilter = function (star) {
    currentReviewStarFilter = currentReviewStarFilter === star ? "all" : star;
    document.querySelectorAll("#reviewStarFilterPills .filter-pill").forEach((btn) => {
      const match = String(btn.dataset.star) === String(currentReviewStarFilter);
      btn.classList.toggle("active", match);
    });
    renderReviews();
  };

  window.renderReviews = function () {
    if (!state) return;
    const reviews = state.reviews || [];
    const total = reviews.length;

    // Calculate linear star counts 5 -> 1 and average
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    reviews.forEach((r) => {
      const star = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
      counts[star]++;
      sum += star;
    });

    const avg = total > 0 ? (sum / total) : 5.0;
    const avgFormatted = avg.toFixed(1);

    // Update Summary & Hero Stat
    const avgEl = document.getElementById("avgScoreValue");
    const starsEl = document.getElementById("avgStarsDisplay");
    const countEl = document.getElementById("totalReviewsCount");
    const heroStatEl = document.getElementById("heroAvgRating");

    if (avgEl) avgEl.textContent = avgFormatted;
    if (starsEl) starsEl.innerHTML = renderStarsHtml(avg);
    if (countEl) countEl.textContent = `${total} ${t("reviewsCountSuffix")}`;
    if (heroStatEl) heroStatEl.textContent = `${avgFormatted} ★`;

    // Render Linear 5->1 Google Rating Bars
    const barsEl = document.getElementById("linearBarsContainer");
    if (barsEl) {
      let barsHtml = "";
      for (let s = 5; s >= 1; s--) {
        const pct = total > 0 ? Math.round((counts[s] / total) * 100) : 0;
        const activeClass = Number(currentReviewStarFilter) === s ? "active-filter" : "";
        barsHtml += `
          <button type="button" class="linear-bar-row ${activeClass}" onclick="setReviewStarFilter(${s})" aria-label="${s} stars: ${counts[s]}">
            <span class="linear-bar-label">${s} <span class="tiny-star">★</span></span>
            <span class="linear-bar-track">
              <span class="linear-bar-fill" style="width:${pct}%"></span>
            </span>
            <span class="linear-bar-count">${counts[s]}</span>
          </button>
        `;
      }
      barsEl.innerHTML = barsHtml;
    }

    // Filter & Sort Reviews List
    let filtered = reviews.filter((r) =>
      currentReviewStarFilter === "all" ? true : Number(r.rating) === Number(currentReviewStarFilter)
    );

    const sortMode = document.getElementById("reviewsSortSelect")?.value || "newest";
    filtered = [...filtered].sort((a, b) => {
      if (sortMode === "highest") return b.rating - a.rating;
      if (sortMode === "lowest") return a.rating - b.rating;
      return String(b.date || "").localeCompare(String(a.date || ""));
    });

    const grid = document.getElementById("reviewsGrid");
    if (!grid) return;

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="empty-state"><p>${escapeHtml(t("reviewsNoMatch"))}</p></div>`;
      return;
    }

    grid.innerHTML = filtered
      .map((rev) => {
        const initial = (rev.name || "?").trim().charAt(0).toUpperCase();
        const isVoted = helpfulVotedIds.has(rev.id);
        const ownerReplyHtml = rev.reply
          ? `<div class="review-owner-reply"><strong>${escapeHtml(t("reviewsOwnerReplyLabel"))}</strong>${escapeHtml(rev.reply)}</div>`
          : "";

        const adminControls = editMode
          ? `
            <div style="display:flex; gap:6px;">
              <button type="button" class="mini-btn" onclick="replyToReview('${escapeHtml(rev.id)}')">${escapeHtml(t("reviewsAddReplyBtn"))}</button>
              <button type="button" class="mini-btn danger" onclick="deleteReview('${escapeHtml(rev.id)}')">${escapeHtml(t("reviewsDeleteBtn"))}</button>
            </div>
          `
          : "";

        return `
          <article class="review-card">
            <div class="review-header">
              <div class="reviewer-info">
                <div class="reviewer-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
                <div>
                  <div class="reviewer-name">${escapeHtml(rev.name)}</div>
                  <div class="review-date">${escapeHtml(rev.date || "")}</div>
                </div>
              </div>
              <div class="stars-display" style="font-size:1.08rem;" aria-label="${rev.rating} / 5">${renderStarsHtml(rev.rating)}</div>
            </div>
            ${rev.topic ? `<span class="review-topic-tag">${escapeHtml(rev.topic)}</span>` : ""}
            <p class="review-text">${escapeHtml(rev.text)}</p>
            ${ownerReplyHtml}
            <div class="review-footer">
              <button type="button" class="helpful-btn ${isVoted ? "voted" : ""}" onclick="toggleHelpful('${escapeHtml(rev.id)}')">
                <span>👍</span>
                <span>${escapeHtml(t("reviewsHelpful"))} (${rev.helpful || 0})</span>
              </button>
              ${adminControls}
            </div>
          </article>
        `;
      })
      .join("");
  };

  /* Interactive Feedback Window Modal */
  window.openFeedbackModal = function () {
    document.getElementById("feedbackForm").reset();
    document.getElementById("revName").disabled = false;
    setReviewStars(5);
    openModal("feedbackModal");
  };

  window.setReviewStars = function (val) {
    selectedReviewStars = Math.min(5, Math.max(1, Number(val) || 5));
    const slider = document.getElementById("linearStarSlider");
    if (slider) slider.value = String(selectedReviewStars);

    document.querySelectorAll("#modalStarButtons .star-pick-btn").forEach((btn) => {
      const starNum = Number(btn.dataset.val);
      btn.classList.toggle("active", starNum <= selectedReviewStars);
    });

    updateStarCaption(selectedReviewStars);
  };

  function updateStarCaption(val) {
    const caption = document.getElementById("starRatingCaption");
    const labels = window.SITE_I18N[currentLang]?.starLabels;
    if (caption && labels && labels[val]) {
      caption.textContent = labels[val];
    }
  }

  window.toggleAnonName = function () {
    const isAnon = document.getElementById("revAnon").checked;
    const nameInput = document.getElementById("revName");
    nameInput.disabled = isAnon;
    if (isAnon) nameInput.value = "";
  };

  window.submitPatientReview = async function (e) {
    e.preventDefault();
    const isAnon = document.getElementById("revAnon").checked;
    const rawName = document.getElementById("revName").value.trim();
    const name = isAnon || !rawName ? t("feedbackAnonName") : rawName;
    const topicSelect = document.getElementById("revTopic");
    const topic = topicSelect.options[topicSelect.selectedIndex]?.textContent || "";
    const text = document.getElementById("revText").value.trim();

    if (!text) return;

    state.reviews.unshift({
      id: "rev_" + Date.now(),
      name,
      rating: selectedReviewStars,
      topic,
      text,
      date: todayIso(),
      helpful: 0,
      reply: ""
    });

    await window.SiteStorage.saveState(state);
    currentReviewStarFilter = "all";
    document.querySelectorAll("#reviewStarFilterPills .filter-pill").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.star === "all");
    });

    closeModal("feedbackModal");
    renderReviews();
    showToast(t("toastReviewAdded"));
    document.getElementById("reviews")?.scrollIntoView({ behavior: "smooth" });
  };

  window.toggleHelpful = async function (revId) {
    const rev = state.reviews.find((r) => r.id === revId);
    if (!rev) return;
    if (helpfulVotedIds.has(revId)) {
      helpfulVotedIds.delete(revId);
      rev.helpful = Math.max(0, (rev.helpful || 1) - 1);
    } else {
      helpfulVotedIds.add(revId);
      rev.helpful = (rev.helpful || 0) + 1;
    }
    try {
      localStorage.setItem("bh_helpful_votes", JSON.stringify([...helpfulVotedIds]));
    } catch (e) {}
    await window.SiteStorage.saveState(state);
    renderReviews();
  };

  window.replyToReview = async function (revId) {
    const rev = state.reviews.find((r) => r.id === revId);
    if (!rev) return;
    const reply = prompt(t("reviewsOwnerReplyLabel"), rev.reply || "");
    if (reply === null) return;
    rev.reply = reply.trim();
    await window.SiteStorage.saveState(state);
    renderReviews();
    showToast(t("toastSaved"));
  };

  window.deleteReview = async function (revId) {
    if (!confirm(t("confirmDeleteReview"))) return;
    state.reviews = state.reviews.filter((r) => r.id !== revId);
    await window.SiteStorage.saveState(state);
    renderReviews();
  };

  /* ------------------------------------------------------------------------
     Location & Directions (מיקום ודרכי הגעה)
     ------------------------------------------------------------------------ */
  function renderLocation() {
    if (!state || !state.location) return;
    const loc = state.location;
    const query = encodeURIComponent(loc.mapQuery || loc.address);

    document.getElementById("locAddressText").textContent = loc.address || "";
    document.getElementById("locHoursText").textContent = loc.hours || "";

    const phoneLink = document.getElementById("locPhoneLink");
    phoneLink.textContent = loc.phone || "";
    phoneLink.href = "tel:" + (loc.phone || "").replace(/[^+\d]/g, "");

    const emailLink = document.getElementById("locEmailLink");
    emailLink.textContent = loc.email || "";
    emailLink.href = "mailto:" + (loc.email || "");

    // Live Google Maps Embed & One-Click Navigation Apps
    const mapFrame = document.getElementById("clinicMapIframe");
    const targetSrc = `https://maps.google.com/maps?q=${query}&t=&z=15&ie=UTF8&iwloc=&output=embed`;
    if (mapFrame && mapFrame.getAttribute("src") !== targetSrc) {
      mapFrame.src = targetSrc;
    }

    document.getElementById("wazeLink").href = `https://waze.com/ul?q=${query}&navigate=yes`;
    document.getElementById("gmapsLink").href = `https://www.google.com/maps/search/?api=1&query=${query}`;
    document.getElementById("moovitLink").href = `https://moovitapp.com/tripplan/israel-1/poi/he?customerId=4908&ref=1&tll=&fll=&to=${query}`;

    // WhatsApp quick contact button in Booking form
    const waClean = (loc.whatsapp || loc.phone || "").replace(/[^\d]/g, "");
    const waBtn = document.getElementById("whatsappDirectBtn");
    if (waBtn && waClean) {
      waBtn.href = `https://wa.me/${waClean}?text=${encodeURIComponent(t("brand") + " - " + t("contactTitle"))}`;
    }

    // 4 Detailed Directions Cards
    document.getElementById("locCarDirections").textContent = loc.carDirections || "";
    document.getElementById("locTransitDirections").textContent = loc.transitDirections || "";
    document.getElementById("locAccessDirections").textContent = loc.accessDirections || "";
    document.getElementById("locOnlineDirections").textContent = loc.onlineDirections || "";
  }

  window.copyClinicAddress = async function () {
    const addr = state?.location?.address || "";
    if (!addr) return;
    try {
      await navigator.clipboard.writeText(addr);
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = addr;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast(t("locCopiedMsg"));
  };

  window.openLocationModal = function () {
    const loc = state.location;
    document.getElementById("editLocAddress").value = loc.address || "";
    document.getElementById("editLocMapQuery").value = loc.mapQuery || loc.address || "";
    document.getElementById("editLocHours").value = loc.hours || "";
    document.getElementById("editLocPhone").value = loc.phone || "";
    document.getElementById("editLocWhatsapp").value = loc.whatsapp || "";
    document.getElementById("editLocEmail").value = loc.email || "";
    document.getElementById("editLocCar").value = loc.carDirections || "";
    document.getElementById("editLocTransit").value = loc.transitDirections || "";
    document.getElementById("editLocAccess").value = loc.accessDirections || "";
    document.getElementById("editLocOnline").value = loc.onlineDirections || "";
    openModal("locationModal");
  };

  window.saveLocationSettings = async function (e) {
    e.preventDefault();
    state.location = {
      ...state.location,
      address: document.getElementById("editLocAddress").value.trim(),
      mapQuery: document.getElementById("editLocMapQuery").value.trim(),
      hours: document.getElementById("editLocHours").value.trim(),
      phone: document.getElementById("editLocPhone").value.trim(),
      whatsapp: document.getElementById("editLocWhatsapp").value.trim(),
      email: document.getElementById("editLocEmail").value.trim(),
      carDirections: document.getElementById("editLocCar").value.trim(),
      transitDirections: document.getElementById("editLocTransit").value.trim(),
      accessDirections: document.getElementById("editLocAccess").value.trim(),
      onlineDirections: document.getElementById("editLocOnline").value.trim()
    };
    await window.SiteStorage.saveState(state);
    renderLocation();
    closeModal("locationModal");
    showToast(t("toastSaved"));
  };

  /* ------------------------------------------------------------------------
     Backup Export / Import / Reset
     ------------------------------------------------------------------------ */
  window.exportSiteBackup = async function () {
    const data = await window.SiteStorage.exportBackup(state);
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `balance-harmony-backup-${todayIso()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t("toastBackupExported"));
  };

  window.triggerImportBackup = function () {
    const input = document.getElementById("importBackupInput");
    input.value = "";
    input.click();
  };

  window.resetSiteToDefaults = async function () {
    if (!confirm(t("confirmReset"))) return;
    state = await window.SiteStorage.resetAll();
    applyLanguage(currentLang, false);
    await renderHeroAndAboutImages();
    await renderMediaGallery();
    renderReviews();
    renderLocation();
    showToast(t("toastSaved"));
  };

  /* ------------------------------------------------------------------------
     Modals & Booking Form
     ------------------------------------------------------------------------ */
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add("open");
  }

  window.closeModal = function (id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove("open");
  };

  function setupModalBackdropClose() {
    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          if (backdrop.id === "lightboxModal") {
            window.closeLightbox();
          } else {
            backdrop.classList.remove("open");
          }
        }
      });
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        window.closeLightbox();
        document.querySelectorAll(".modal-backdrop.open").forEach((m) => m.classList.remove("open"));
      }
    });
  }

  window.handleFormSubmit = function (e) {
    e.preventDefault();
    const status = document.getElementById("formStatus");
    status.style.display = "block";
    e.target.reset();
    showToast(t("formSuccess"));
  };

  /* ------------------------------------------------------------------------
     AI Assistant Chat Widget
     ------------------------------------------------------------------------ */
  window.toggleChat = function () {
    document.getElementById("chatBox").classList.toggle("open");
  };

  function appendMsg(text, sender) {
    const box = document.getElementById("chatMessages");
    const div = document.createElement("div");
    div.className = "msg " + sender;
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  window.sendQuick = function (qKey) {
    const aKey = qKey.replace("q", "a");
    appendMsg(t(qKey), "user");
    setTimeout(() => appendMsg(t(aKey), "bot"), 280);
  };

  window.sendChat = function () {
    const input = document.getElementById("chatInput");
    const text = input.value.trim();
    if (!text) return;
    appendMsg(text, "user");
    input.value = "";

    const lower = text.toLowerCase();
    let reply = t("aDefault");

    if (/הגע|מיקום|כתובת|חני|waze|אוטובוס|רכבת|адрес|проезд|где|location|address|map|parking/i.test(lower)) {
      reply = `${t("a2")} (${state?.location?.address || ""})`;
    } else if (/משוב|ביקור|כוכב|דירוג|отзыв|рейтинг|review|star|rating/i.test(lower)) {
      reply = t("a4");
    } else if (/בריאות|רפוא|תרופ|פסיכיאטר|здоров|врач|health|medical/i.test(lower)) {
      reply = t("a3");
    } else if (/מפגש|פגיש|זמן|אונליין|сесси|встреч|session|zoom/i.test(lower)) {
      reply = t("a1");
    }

    setTimeout(() => appendMsg(reply, "bot"), 320);
  };

  // Start app once DOM is ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
