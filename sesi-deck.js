(function () {
  const data = window.KIAS_SESSION_DATA;
  if (!data || !Array.isArray(data.slides) || data.slides.length === 0) return;

  let currentSlide = 0;
  let notesOpen = false;
  let notesPopup = null;

  const THEME_KEY = "kias_deck_theme";
  const FONT_KEY = "kias_deck_font_scale";

  let fontScale = parseFloat(localStorage.getItem(FONT_KEY) || "1");
  if (!Number.isFinite(fontScale) || fontScale < 0.85 || fontScale > 1.45) fontScale = 1;
  document.documentElement.style.setProperty("--font-scale", String(fontScale));

  const savedTheme = localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", savedTheme);

  const channelName = `kias_notes_sync_sesi_${data.sesi}`;
  const syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(channelName) : null;

  function unescapeMarkdown(str) {
    return String(str || "").replace(/\\([\\`*_{}\[\]()#+\-.!|&~<>])/g, "$1");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function applyBasicEmphasis(escapedText) {
    return escapedText
      .replace(/\\([\\`*_{}\[\]()#+\-.!|&~<>])/g, "$1")
      .replace(/-&gt;/g, "→")
      .replace(/\*\*\*((?:(?!\*\*\*).)+)\*\*\*/g, "<strong><em>$1</em></strong>")
      .replace(/\*\*((?:(?!\*\*).)+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  }

  function formatRichInline(str) {
    const src = String(str || "");
    const linkRe = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
    let out = "";
    let lastIdx = 0;
    let match;
    while ((match = linkRe.exec(src)) !== null) {
      out += applyBasicEmphasis(escapeHtml(src.slice(lastIdx, match.index)));
      const labelHtml = applyBasicEmphasis(escapeHtml(match[1]));
      const safeHref = escapeHtml(match[2]);
      out += `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="deck-link">${labelHtml}</a>`;
      lastIdx = linkRe.lastIndex;
    }
    out += applyBasicEmphasis(escapeHtml(src.slice(lastIdx)));
    return out;
  }

  function getTagClass(field) {
    if (field === "aqidah") return "tag-aqidah";
    if (field === "fiqih") return "tag-fiqih";
    return "tag-tazkiyah";
  }

  function getScheduleMetaFromStorage() {
    try {
      const raw = localStorage.getItem("kias_schedule_v1");
      if (!raw) return null;
      const st = JSON.parse(raw);
      const ov = st.sessionOverrides?.[String(data.sesi)];
      const def = st.monthDefaults?.[String(data.month || 1)]?.[data.field];
      const tid = ov || def || "";
      const teacherObj = Array.isArray(st.teachers)
        ? st.teachers.find((t) => t.id === tid && t.active && String(t.name || "").trim())
        : null;
      const teacherName = teacherObj ? teacherObj.name.trim() : "";
      const jam = st.scheduleConfig?.timeSlots?.[data.field] || "";
      return { teacherName, jam };
    } catch {
      return null;
    }
  }

  function buildDeckShell() {
    const tagClass = getTagClass(data.field);
    document.title = `Presentasi Sesi ${data.sesi}: ${data.title} — KIAS`;

    document.body.innerHTML = `
      <header class="deck-topbar">
        <div class="deck-left">
          <a href="koordinasi.html#kurikulum" class="back-link">← Koordinasi</a>
          <div class="deck-meta">
            <span class="session-tag ${tagClass}">Sesi ${data.sesi} • ${escapeHtml(data.fieldLabel)}</span>
            <span class="deck-title-short" title="${escapeHtml(data.title)}">${escapeHtml(data.title)}</span>
          </div>
        </div>
        <div class="deck-controls">
          <span class="deck-counter" id="deckCounter">1 / ${data.slides.length}</span>
          <button type="button" class="icon-btn" id="fontDecBtn" title="Perkecil Huruf">A-</button>
          <button type="button" class="icon-btn" id="fontIncBtn" title="Perbesar Huruf">A+</button>
          <button type="button" class="icon-btn" id="themeToggleBtn" title="Ganti Tema Terang / Gelap">${savedTheme === "dark" ? "☀️" : "🌙"}</button>
          <button type="button" class="icon-btn" id="toggleNotesBtn" title="Buka/Tutup Catatan Pengajar di halaman ini (N)">🗒️ Catatan Pengajar</button>
          <button type="button" class="icon-btn" id="openPopupNotesBtn" title="Buka Catatan Pengajar di jendela terpisah agar tidak ikut ter-share Zoom">🪟 Jendela Catatan</button>
          <button type="button" class="icon-btn" id="fullscreenBtn" title="Layar Penuh (F)">⛶ Penuh</button>
        </div>
      </header>
      <div class="progress-track">
        <div class="progress-fill" id="progressFill"></div>
      </div>

      <main class="deck-workspace">
        <div class="slide-stage">
          <article class="slide-card" id="slideCard"></article>
        </div>

        <section class="notes-drawer" id="notesDrawer" aria-label="Catatan Lisan Pengajar" hidden>
          <div class="notes-header">
            <div>
              <strong>🗒️ Catatan Pengajar (Khusus Ustadz — Tidak Wajib Ditampilkan ke Peserta)</strong>
            </div>
            <span class="notes-badge" id="notesStageBadge">Tahap Sesi</span>
          </div>
          <div class="notes-content" id="notesContent"></div>
        </section>
      </main>

      <footer class="deck-footer">
        <div class="slide-dots" id="slideDots" aria-label="Pilih Slide"></div>
        <div class="nav-btn-group">
          <button type="button" class="icon-btn" id="prevSlideBtn">← Sebelumnya</button>
          <button type="button" class="btn-primary" id="nextSlideBtn">Berikutnya →</button>
        </div>
      </footer>
    `;
  }

  function renderDalilItem(d) {
    const cleanArab = unescapeMarkdown(d.arab || "").replace(/\*+/g, "").trim();
    return `
      <div class="dalil-box">
        ${d.label ? `<span class="dalil-label">${formatRichInline(d.label)}</span>` : ""}
        ${cleanArab ? `<div class="dalil-arab ${d.hero ? "is-hero" : ""}" lang="ar">${escapeHtml(cleanArab)}</div>` : ""}
        ${d.latin ? `<div class="dalil-latin">${formatRichInline(d.latin)}</div>` : ""}
        ${d.arti ? `<div class="dalil-arti">${formatRichInline(d.arti)}</div>` : ""}
        ${d.sumber ? `<div class="dalil-sumber">📚 Sumber: ${formatRichInline(d.sumber)}</div>` : ""}
      </div>
    `;
  }

  function renderRichBlock(block) {
    if (!block) return "";
    if (block.kind === "dalil") {
      return renderDalilItem(block);
    }
    if (block.kind === "callout") {
      const toneClass =
        block.tone === "sand" ? "is-sand"
        : block.tone === "question" ? "is-question"
        : block.tone === "warn" ? "is-warn"
        : "";
      return `<div class="rich-callout ${toneClass}">${block.heading ? `<strong style="display:block; margin-bottom:4px;">${formatRichInline(block.heading)}</strong>` : ""}${formatRichInline(block.text)}</div>`;
    }
    if (block.kind === "flow") {
      const stepsHtml = (block.items || []).map((st, idx) => `
        <div class="flow-step">
          <span class="flow-step-num">${escapeHtml(st.badge || `Tahap ${idx + 1}`)}</span>
          <h4>${formatRichInline(st.title || "")}</h4>
          ${st.desc ? `<p>${formatRichInline(st.desc)}</p>` : ""}
        </div>
      `).join("");
      return `<div class="flow-grid">${stepsHtml}</div>`;
    }
    if (block.kind === "refs") {
      const refsHtml = (block.items || []).map((item, idx) => {
        const text = typeof item === "string" ? item : item.text;
        return `<li><span class="refs-num">${idx + 1}.</span><span>${formatRichInline(text)}</span></li>`;
      }).join("");
      return `<ol class="refs-list">${refsHtml}</ol>`;
    }
    if (block.kind === "table") {
      const headersHtml = (block.headers || []).map((h) => `<th>${formatRichInline(h)}</th>`).join("");
      const rowsHtml = (block.rows || []).map((r) => `
        <tr>${r.map((cell, idx) => `<td>${idx === 0 ? `<strong>${formatRichInline(cell)}</strong>` : formatRichInline(cell)}</td>`).join("")}</tr>
      `).join("");
      return `<div class="deck-table-wrap"><table class="deck-table"><thead><tr>${headersHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
    }
    if (block.kind === "bullets") {
      const itemsHtml = (block.items || []).map((item, idx) => {
        const text = typeof item === "string" ? item : item.text;
        const tone = typeof item === "object" && item?.tone ? `is-tone-${item.tone}` : "";
        const children = Array.isArray(item?.children) ? item.children : [];
        const subHtml = children.length > 0
          ? `<ul class="sub-bullets">${children.map((ch) => `<li>${formatRichInline(ch)}</li>`).join("")}</ul>`
          : "";
        const prefix = block.ordered ? `<strong style="color:var(--sage-text); margin-right:6px;">${idx + 1}.</strong>` : "";
        return `<li class="${tone}">${prefix}${formatRichInline(text)}${subHtml}</li>`;
      }).join("");
      const colClass = block.columns === 2 ? "is-two-col" : "";
      return `<ul class="bullets-list ${block.ordered ? "is-ordered" : ""} ${colClass}">${itemsHtml}</ul>`;
    }
    return "";
  }

  function renderSlideBody(slide, slideIdx) {
    if (slide.type === "cover") {
      const sched = getScheduleMetaFromStorage();
      const extraBits = [];
      if (sched?.teacherName) extraBits.push(`👨‍🏫 ${sched.teacherName}`);
      if (sched?.jam) extraBits.push(`⏰ ${sched.jam}`);
      const metaHtml = Array.isArray(slide.metaItems) && slide.metaItems.length > 0
        ? `<div class="cover-meta-grid">${slide.metaItems.map((m) => `
            <div class="cover-meta-card">
              <strong>${escapeHtml(m.label)}</strong>
              <div>${formatRichInline(m.value)}</div>
            </div>
          `).join("")}</div>`
        : "";
      return `
        <div class="cover-wrap">
          <span class="cover-pill">KIAS • Program Agama Lansia 3 Bulan • ${escapeHtml(data.weekLabel)}</span>
          <span class="cover-bismillah ar" lang="ar">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</span>
          <h1 class="slide-h1">${formatRichInline(data.title)}</h1>
          <p class="slide-lead" style="margin-left:auto; margin-right:auto;">
            ${formatRichInline(slide.subtitle || `${data.fieldLabel} • Sesi ${data.sesi} dari 36 Pertemuan`)}
          </p>
          ${extraBits.length > 0 ? `<div class="cover-schedule-badge">${extraBits.map(escapeHtml).join(" &nbsp;•&nbsp; ")}</div>` : ""}
          ${metaHtml}
          ${data.goal ? `<div class="cover-goal"><strong>🎯 Tujuan Sesi:</strong><br>${formatRichInline(data.goal)}</div>` : ""}
        </div>
      `;
    }

    if (slide.type === "rich") {
      const blocksHtml = (slide.blocks || []).map(renderRichBlock).join("");
      const isLast = slideIdx === data.slides.length - 1;
      const nextNav = isLast
        ? `<div class="deck-next-row">
            <span style="color:var(--text-muted); font-size:0.92rem;">Akhir presentasi Sesi ${data.sesi}. Jazakumullahu khairan Bapak &amp; Ibu.</span>
            ${data.sesi < 12
              ? `<a href="sesi-${data.sesi + 1}.html" class="btn-primary">Lanjut ke Sesi ${data.sesi + 1} →</a>`
              : `<a href="koordinasi.html#kurikulum" class="btn-primary">Kembali ke Kurikulum Koordinasi ✓</a>`}
          </div>`
        : "";
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${formatRichInline(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${formatRichInline(slide.intro)}</p>` : ""}
        <div class="rich-blocks">${blocksHtml}</div>
        ${slide.takeaway ? `<div class="takeaway-box" style="margin-top:14px;">${formatRichInline(slide.takeaway)}</div>` : ""}
        ${nextNav}
      `;
    }

    if (slide.type === "murojaah") {
      const itemsHtml = (slide.recapItems || []).map((item) => `<li>${escapeHtml(item)}</li>`).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${slide.highlight ? `<div class="murojaah-box"><strong>📌 Ingat Kembali:</strong><p style="margin-top:6px; font-size:1.05rem;">${escapeHtml(slide.highlight)}</p></div>` : ""}
        ${itemsHtml ? `<ul class="murojaah-list">${itemsHtml}</ul>` : ""}
        ${slide.dalils ? `<div style="margin-top:14px;">${slide.dalils.map(renderDalilItem).join("")}</div>` : ""}
        ${slide.takeaway ? `<div class="takeaway-box" style="margin-top:14px;"><strong>🌿 Pengantar Materi Hari Ini:</strong> ${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "dalil") {
      const dalilsHtml = (slide.dalils || []).map(renderDalilItem).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${dalilsHtml}
        ${slide.takeaway ? `<div class="takeaway-box"><strong>💡 Pesan Praktis:</strong> ${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "points") {
      const cardsHtml = (slide.points || []).map((pt, idx) => `
        <div class="point-card ${idx % 2 === 1 ? "is-sand" : ""}">
          <div class="point-head">
            <span class="step-circle">${idx + 1}</span>
            <span>${escapeHtml(pt.title)}</span>
          </div>
          <div class="point-body">${escapeHtml(pt.desc)}</div>
        </div>
      `).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        <div class="points-grid">${cardsHtml}</div>
        ${slide.takeaway ? `<div class="takeaway-box" style="margin-top:16px;">${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "table") {
      const headersHtml = (slide.headers || []).map((h) => `<th>${escapeHtml(h)}</th>`).join("");
      const rowsHtml = (slide.rows || []).map((r) => `
        <tr>${r.map((cell, idx) => `<td>${idx === 0 ? `<strong>${escapeHtml(cell)}</strong>` : escapeHtml(cell)}</td>`).join("")}</tr>
      `).join("");
      const flowHtml = (slide.flowSteps || []).map((st, idx) => `
        <div class="flow-step">
          <span class="flow-step-num">Langkah ${idx + 1}</span>
          <h4>${escapeHtml(st.title)}</h4>
          <p>${escapeHtml(st.desc)}</p>
        </div>
      `).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${headersHtml ? `<div class="deck-table-wrap"><table class="deck-table"><thead><tr>${headersHtml}</tr></thead><tbody>${rowsHtml}</tbody></table></div>` : ""}
        ${flowHtml ? `<div class="flow-grid">${flowHtml}</div>` : ""}
        ${slide.takeaway ? `<div class="takeaway-box">${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "talaqqi") {
      const chunksHtml = (slide.chunks || []).map((ch, idx) => `
        <div class="talaqqi-chunk">
          <div class="talaqqi-num">Penggalan ${idx + 1}${ch.repeat ? ` • ${escapeHtml(ch.repeat)}` : ""}</div>
          <div class="talaqqi-phrase">${escapeHtml(ch.phrase)}</div>
        </div>
      `).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${slide.dalil ? renderDalilItem(slide.dalil) : ""}
        ${chunksHtml ? `<div class="talaqqi-grid">${chunksHtml}</div>` : ""}
        ${slide.takeaway ? `<div class="takeaway-box"><strong>🤲 Panduan Pengamalan:</strong> ${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "practice") {
      const stepsHtml = (slide.steps || []).map((st, idx) => `
        <li><strong>${idx + 1}. ${escapeHtml(st.title)}:</strong> ${escapeHtml(st.desc)}</li>
      `).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${slide.dalils ? slide.dalils.map(renderDalilItem).join("") : ""}
        ${stepsHtml ? `<ul class="bullets-list">${stepsHtml}</ul>` : ""}
        ${slide.prompt ? `<div class="practice-prompt">💬 ${escapeHtml(slide.prompt)}</div>` : ""}
      `;
    }

    if (slide.type === "quiz") {
      const ansHtml = (slide.answers || []).map((a) => `
        <div class="quiz-answer-card">
          ${a.title ? `<strong style="display:block; margin-bottom:4px; color:var(--sage-text);">${escapeHtml(a.title)}</strong>` : ""}
          <span>${escapeHtml(a.desc)}</span>
        </div>
      `).join("");
      return `
        ${slide.eyebrow ? `<div class="slide-eyebrow">${escapeHtml(slide.eyebrow)}</div>` : ""}
        <h2 class="slide-h2">${escapeHtml(slide.title)}</h2>
        ${slide.intro ? `<p class="slide-lead">${escapeHtml(slide.intro)}</p>` : ""}
        ${slide.question ? `<div class="quiz-question-box">❓ ${escapeHtml(slide.question)}</div>` : ""}
        ${ansHtml}
        ${slide.takeaway ? `<div class="takeaway-box" style="margin-top:8px;"><strong>🗣️ Ruang Tanya Jawab:</strong> ${escapeHtml(slide.takeaway)}</div>` : ""}
      `;
    }

    if (slide.type === "closing") {
      const takeawaysHtml = (slide.keyPoints || []).map((kp, idx) => `
        <div class="point-card">
          <div class="point-head"><span class="step-circle">${idx + 1}</span><span>Poin ${idx + 1}</span></div>
          <div class="point-body">${escapeHtml(kp)}</div>
        </div>
      `).join("");
      const nextNav = data.sesi < 12
        ? `<a href="sesi-${data.sesi + 1}.html" class="btn-primary" style="margin-top:16px;">Lanjut ke Sesi ${data.sesi + 1} →</a>`
        : `<a href="koordinasi.html#kurikulum" class="btn-primary" style="margin-top:16px;">Kembali ke Kurikulum Koordinasi ✓</a>`;
      return `
        <div class="slide-eyebrow">${escapeHtml(slide.eyebrow || "Penutup Sesi")}</div>
        <h2 class="slide-h2">${escapeHtml(slide.title || "3 Poin Inti & Doa Penutup Majelis")}</h2>
        <div class="points-grid" style="margin-bottom:16px;">${takeawaysHtml}</div>
        <div class="dalil-box">
          <span class="dalil-label">Doa Kafaratul Majelis</span>
          <div class="dalil-arab" lang="ar">سُبْحَانَكَ اللَّهُمَّ وَبِحَمْدِكَ، أَشْهَدُ أَنْ لَا إِلَهَ إِلَّا أَنْتَ، أَسْتَغْفِرُكَ وَأَتُوبُ إِلَيْكَ</div>
          <div class="dalil-latin">Subhanakallahumma wa bihamdika, asyhadu alla ilaha illa anta, astaghfiruka wa atubu ilaik</div>
          <div class="dalil-arti">"Mahasuci Engkau ya Allah, dan segala puji bagi-Mu. Aku bersaksi bahwa tiada sesembahan yang berhak disembah kecuali Engkau, aku memohon ampun dan bertaubat kepada-Mu."</div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <span style="color:var(--text-muted); font-size:0.92rem;">Jazakumullahu khairan Bapak &amp; Ibu atas kesungguhannya hari ini.</span>
          ${nextNav}
        </div>
      `;
    }

    return `<h2 class="slide-h2">${escapeHtml(slide.title)}</h2>`;
  }

  function renderNotesHtml(slide) {
    const notes = slide.notes || [];
    if (notes.length === 0) {
      return `<p style="color:var(--text-muted);">Ikuti poin tampilan layar dengan tempo tenang dan sapaan hangat kepada Bapak/Ibu peserta.</p>`;
    }
    return notes.map((n) => {
      if (typeof n === "string") {
        return `<p>${formatRichInline(n)}</p>`;
      }
      return `
        <div class="note-quote-card">
          ${n.heading ? `<strong>${formatRichInline(n.heading)}</strong>` : ""}
          ${n.arab ? `<span class="ar" lang="ar">${escapeHtml(unescapeMarkdown(n.arab))}</span>` : ""}
          ${n.text ? `<p style="margin-top:4px;">${formatRichInline(n.text)}</p>` : ""}
          ${n.source ? `<div style="font-size:0.78rem; color:var(--text-muted); margin-top:4px;">Rujukan: ${formatRichInline(n.source)}</div>` : ""}
        </div>
      `;
    }).join("");
  }

  function syncNotesPopup(slide) {
    if (!notesPopup || notesPopup.closed) return;
    try {
      const doc = notesPopup.document;
      const theme = document.documentElement.getAttribute("data-theme") || "light";
      doc.documentElement.setAttribute("data-theme", theme);
      const badgeEl = doc.getElementById("popBadge");
      const titleEl = doc.getElementById("popSlideTitle");
      const bodyEl = doc.getElementById("popNotesBody");
      const prevEl = doc.getElementById("popPrevBtn");
      const nextEl = doc.getElementById("popNextBtn");
      if (badgeEl) badgeEl.textContent = `Slide ${currentSlide + 1} / ${data.slides.length} • ${slide.stage || "Materi"}`;
      if (titleEl) titleEl.textContent = slide.title || data.title;
      if (bodyEl) bodyEl.innerHTML = renderNotesHtml(slide);
      if (prevEl) prevEl.disabled = currentSlide === 0;
      if (nextEl) nextEl.disabled = currentSlide === data.slides.length - 1;
    } catch {
      // Ignore cross-context edge cases
    }
  }

  function openNotesPopup() {
    if (notesPopup && !notesPopup.closed) {
      notesPopup.focus();
      syncNotesPopup(data.slides[currentSlide]);
      return;
    }
    notesPopup = window.open("", `kiasNotesSesi${data.sesi}`, "width=540,height=720,resizable=yes,scrollbars=yes");
    if (!notesPopup) {
      alert("Pop-up jendela catatan diblokir oleh browser. Gunakan tombol 'Catatan Pengajar' atau izinkan pop-up untuk situs ini.");
      return;
    }
    const theme = document.documentElement.getAttribute("data-theme") || "light";
    notesPopup.document.open();
    notesPopup.document.write(`<!DOCTYPE html>
<html lang="id" data-theme="${theme}">
<head>
  <meta charset="UTF-8" />
  <title>Catatan Pengajar — Sesi ${data.sesi}: ${escapeHtml(data.title)}</title>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap" />
  <link rel="stylesheet" href="sesi-deck.css" />
  <style>
    body { padding: 18px; background: var(--bg); }
    .pop-head { display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:12px; padding-bottom:10px; border-bottom:1px solid var(--border); }
    .pop-card { background:var(--surface); border:1px solid var(--border-strong); border-radius:16px; padding:18px; box-shadow:var(--shadow-sm); }
    .pop-nav { display:flex; justify-content:space-between; gap:10px; margin-top:16px; padding-top:12px; border-top:1px solid var(--border); }
  </style>
</head>
<body>
  <div class="pop-head">
    <span class="notes-badge" id="popBadge"></span>
    <span style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">Catatan Pengajar • Sesi ${data.sesi}</span>
  </div>
  <div class="pop-card">
    <h2 id="popSlideTitle" style="font-size:1.12rem; font-weight:800; margin-bottom:12px;"></h2>
    <div id="popNotesBody" class="notes-content"></div>
    <div class="pop-nav">
      <button type="button" class="icon-btn" id="popPrevBtn">← Slide Sebelumnya</button>
      <button type="button" class="btn-primary" id="popNextBtn">Slide Berikutnya →</button>
    </div>
  </div>
</body>
</html>`);
    notesPopup.document.close();

    const attachPopupHandlers = () => {
      const pBtn = notesPopup.document.getElementById("popPrevBtn");
      const nBtn = notesPopup.document.getElementById("popNextBtn");
      if (pBtn) pBtn.addEventListener("click", () => goToSlide(currentSlide - 1));
      if (nBtn) nBtn.addEventListener("click", () => goToSlide(currentSlide + 1));
      syncNotesPopup(data.slides[currentSlide]);
    };
    setTimeout(attachPopupHandlers, 60);
  }

  function render() {
    const slide = data.slides[currentSlide];
    document.getElementById("deckCounter").textContent = `${currentSlide + 1} / ${data.slides.length}`;
    document.getElementById("progressFill").style.width = `${((currentSlide + 1) / data.slides.length) * 100}%`;
    document.getElementById("slideCard").innerHTML = renderSlideBody(slide, currentSlide);

    document.getElementById("notesStageBadge").textContent = slide.stage || "Materi Inti";
    document.getElementById("notesContent").innerHTML = renderNotesHtml(slide);

    document.getElementById("prevSlideBtn").disabled = currentSlide === 0;
    const nextBtn = document.getElementById("nextSlideBtn");
    nextBtn.disabled = currentSlide === data.slides.length - 1;
    nextBtn.textContent = currentSlide === data.slides.length - 1 ? "Akhir Sesi ✓" : "Berikutnya →";

    const dotsEl = document.getElementById("slideDots");
    dotsEl.innerHTML = data.slides.map((_, idx) => `
      <button type="button" class="dot-btn ${idx === currentSlide ? "active" : ""}" data-slide-idx="${idx}" aria-label="Buka Slide ${idx + 1}">${idx + 1}</button>
    `).join("");
    dotsEl.querySelectorAll(".dot-btn").forEach((btn) => {
      btn.addEventListener("click", () => goToSlide(Number(btn.dataset.slideIdx)));
    });

    syncNotesPopup(slide);
    if (syncChannel) {
      syncChannel.postMessage({ type: "slide", index: currentSlide });
    }
  }

  function goToSlide(idx) {
    const clamped = Math.max(0, Math.min(data.slides.length - 1, idx));
    if (clamped === currentSlide) return;
    currentSlide = clamped;
    render();
  }

  function toggleNotesDrawer() {
    notesOpen = !notesOpen;
    const drawer = document.getElementById("notesDrawer");
    const btn = document.getElementById("toggleNotesBtn");
    if (drawer) drawer.hidden = !notesOpen;
    if (btn) btn.classList.toggle("is-active", notesOpen);
  }

  function readInitialSlideIndex() {
    try {
      const qsSlide = new URLSearchParams(window.location.search).get("slide");
      const hashMatch = window.location.hash.match(/slide=(\d+)/i);
      const raw = qsSlide || (hashMatch ? hashMatch[1] : "");
      const num = parseInt(raw, 10);
      if (Number.isFinite(num) && num >= 1 && num <= data.slides.length) {
        return num - 1;
      }
    } catch {
      // Ignore invalid URL
    }
    return 0;
  }

  currentSlide = readInitialSlideIndex();
  buildDeckShell();
  render();

  document.getElementById("prevSlideBtn").addEventListener("click", () => goToSlide(currentSlide - 1));
  document.getElementById("nextSlideBtn").addEventListener("click", () => goToSlide(currentSlide + 1));
  document.getElementById("toggleNotesBtn").addEventListener("click", toggleNotesDrawer);
  document.getElementById("openPopupNotesBtn").addEventListener("click", openNotesPopup);

  document.getElementById("fontIncBtn").addEventListener("click", () => {
    fontScale = Math.min(1.45, +(fontScale + 0.06).toFixed(2));
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    localStorage.setItem(FONT_KEY, String(fontScale));
  });

  document.getElementById("fontDecBtn").addEventListener("click", () => {
    fontScale = Math.max(0.85, +(fontScale - 0.06).toFixed(2));
    document.documentElement.style.setProperty("--font-scale", String(fontScale));
    localStorage.setItem(FONT_KEY, String(fontScale));
  });

  document.getElementById("themeToggleBtn").addEventListener("click", (e) => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    localStorage.setItem(THEME_KEY, next);
    e.currentTarget.textContent = next === "dark" ? "☀️" : "🌙";
    syncNotesPopup(data.slides[currentSlide]);
  });

  document.getElementById("fullscreenBtn").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") {
      e.preventDefault();
      goToSlide(currentSlide + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      goToSlide(currentSlide - 1);
    } else if (e.key === "n" || e.key === "N") {
      toggleNotesDrawer();
    } else if (e.key === "f" || e.key === "F") {
      document.getElementById("fullscreenBtn")?.click();
    }
  });
})();
