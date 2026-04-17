(() => {
  if (window.__slp_loaded) return;
  window.__slp_loaded = true;

  // --- Constants ---
  const CONFIG = {
    PREVIEW_MESSAGE: "SLP_IFRAME_NON_LINK_CLICK",
    SPACE_KEY: "Space",
    ESC_KEY: "Escape",
    DEFAULT_BLOCKED: ["youtube.com"],
    MOVE_THRESHOLD: 5,
    IMAGE_RECOVERY_DEBOUNCE: 300
  };

  // --- State ---
  const state = {
    isBlocked: false,
    autoHoverEnabled: false,
    autoHoverDelay: 2.0,
    lastLink: null,
    lastAutoOpenedLink: null,
    lastMouseX: 0,
    lastMouseY: 0,
    isOpen: false,
    mouseMovePending: false,
    mouseDownPos: { x: 0, y: 0 },
    hoverTimer: null,
    overlay: null,
    previewWindow: null,
    previewFrame: null,
    hostname: window.location.hostname
  };

  // --- Utilities ---
  const utils = {
    isEditable(target) {
      const tag = target?.tagName?.toLowerCase();
      return ["input", "textarea", "select"].includes(tag) || !!target?.isContentEditable;
    },
    getLink(target) {
      return target?.closest?.("a[href]") || null;
    },
    clearTimer() {
      if (state.hoverTimer) {
        clearTimeout(state.hoverTimer);
        state.hoverTimer = null;
      }
    },
    safeStorageGet(keys, callback) {
      try {
        chrome.storage.sync.get(keys, (res) => {
          if (chrome.runtime.lastError) return;
          callback(res);
        });
      } catch (e) {}
    }
  };

  // --- Initialization ---
  utils.safeStorageGet(["blockedDomains", "autoHoverEnabled", "autoHoverDelay"], (res) => {
    state.isBlocked = (res.blockedDomains || CONFIG.DEFAULT_BLOCKED).includes(state.hostname);
    state.autoHoverEnabled = res.autoHoverEnabled || false;
    if (res.autoHoverDelay) state.autoHoverDelay = res.autoHoverDelay;
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    if (changes.blockedDomains) state.isBlocked = changes.blockedDomains.newValue.includes(state.hostname);
    if (changes.autoHoverEnabled) state.autoHoverEnabled = changes.autoHoverEnabled.newValue;
    if (changes.autoHoverDelay) state.autoHoverDelay = changes.autoHoverDelay.newValue;
  });

  // --- Preview Logic ---
  const uiManager = {
    ensureOverlay() {
      if (state.overlay) return;

      const div = document.createElement("div");
      div.className = "slp-overlay";
      div.innerHTML = `
        <div class="slp-window">
          <div class="slp-handle"></div>
          <div class="slp-blur"></div>
          <button class="slp-summary-btn" title="AI 요약">
            <svg viewBox="0 0 24 24"><path d="M19 13H5v-2h14v2zM7 19h10v-2H7v2zm12-12H5v2h14V7z"/></svg>
            요약하기
          </button>
          <iframe class="slp-iframe" src="about:blank"></iframe>
          <div class="slp-summary-panel">
            <div class="slp-summary-header">
              <div class="slp-summary-title">✨ SpacePop AI Summary</div>
              <div class="slp-summary-controls">
                <button class="slp-summary-copy" title="요약 내용 복사">
                  <svg viewBox="0 0 24 24"><path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z"/></svg>
                </button>
                <button class="slp-summary-close" title="미리보기로 돌아가기">
                  <svg viewBox="0 0 24 24"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
                </button>
              </div>
            </div>
            <div class="slp-summary-scroll">
              <div class="slp-summary-content"></div>
            </div>
          </div>
        </div>
      `;

      state.overlay = div;
      state.previewWindow = div.querySelector(".slp-window");
      state.previewFrame = div.querySelector(".slp-iframe");

      const summaryBtn = div.querySelector(".slp-summary-btn");
      const summaryPanel = div.querySelector(".slp-summary-panel");
      const summaryClose = div.querySelector(".slp-summary-close");
      const summaryCopy = div.querySelector(".slp-summary-copy");
      const summaryContent = div.querySelector(".slp-summary-content");

      summaryCopy.onclick = () => {
        const text = summaryContent.innerText || summaryContent.textContent;
        if (!text || text.includes("분석하는 중입니다")) return;

        navigator.clipboard.writeText(text).then(() => {
          const originalHtml = summaryCopy.innerHTML;
          summaryCopy.classList.add("slp-copied");
          summaryCopy.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`;
          setTimeout(() => {
            summaryCopy.classList.remove("slp-copied");
            summaryCopy.innerHTML = originalHtml;
          }, 2000);
        });
      };

      summaryBtn.onclick = () => {
        if (summaryBtn.classList.contains("slp-loading")) return;
        
        summaryBtn.dataset.originalHtml = summaryBtn.innerHTML;
        summaryBtn.classList.add("slp-loading");
        summaryBtn.innerHTML = `<svg viewBox="0 0 24 24"><path d="M12 4V2C6.48 2 2 6.48 2 12h2c0-4.41 3.59-8 8-8z"/></svg> 요약 생성 중...`;
        
        summaryContent.innerHTML = `
          <div class="slp-loading-container">
            <p>AI가 글을 읽고 분석하는 중입니다...</p>
            <div class="slp-loading-dots"><div class="slp-dot"></div><div class="slp-dot"></div><div class="slp-dot"></div></div>
          </div>`;
          
        state.previewFrame.contentWindow.postMessage({ type: "SLP_GET_TEXT" }, "*");
      };

      summaryClose.onclick = () => summaryPanel.classList.remove("slp-show");
      state.overlay.onclick = (e) => { if (e.target === state.overlay) uiManager.close(); };

      document.documentElement.appendChild(state.overlay);
    },

    position() {
      if (!state.previewWindow) return;
      const { lastMouseX, lastMouseY } = state;
      const width = state.previewWindow.offsetWidth || 720;
      const height = state.previewWindow.offsetHeight || 880;
      const gap = 6;
      const margin = 12;

      let left = lastMouseX + gap;
      if (left + width + margin > window.innerWidth) left = lastMouseX - gap - width;
      if (left < margin) left = margin;

      const centerTop = (window.innerHeight - height) / 2;
      let top = Math.round(centerTop * 0.8 + lastMouseY * 0.2);
      if (top + height + margin > window.innerHeight) top = window.innerHeight - height - margin;
      if (top < margin) top = margin;

      Object.assign(state.previewWindow.style, { left: `${left}px`, top: `${top}px`, right: "auto" });
    },

    open(url) {
      if (!url || window !== window.top) return;
      uiManager.ensureOverlay();

      const finalUrl = new URL(url);
      finalUrl.searchParams.set("slp_cb", Date.now());
      
      state.previewFrame.src = finalUrl.toString();
      uiManager.position();

      requestAnimationFrame(() => {
        state.overlay.classList.add("slp-show");
        state.isOpen = true;
      });
    },

    close() {
      if (window !== window.top || !state.overlay) return;
      state.overlay.classList.remove("slp-show");
      state.overlay.querySelector(".slp-summary-panel")?.classList.remove("slp-show");
      state.isOpen = false;

      if (document.activeElement === state.previewFrame) {
        state.previewFrame.blur();
        window.focus();
      }

      setTimeout(() => {
        if (!state.isOpen && state.previewFrame) state.previewFrame.src = "about:blank";
      }, 220);
    }
  };

  // --- Summary Core Logic ---
  const summaryLogic = {
    render(markdown) {
      if (!markdown) return "";
      
      // Basic MD to HTML conversion
      let html = markdown
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/^\*\s+(.*)$/gm, "• $1");

      const sections = html.split("##").filter(s => s.trim());
      if (sections.length === 0 || (!markdown.includes("##") && markdown.trim())) {
        return `<div class="slp-summary-section"><p class="slp-summary-p">${html.replace(/\n/g, "<br>")}</p></div>`;
      }

      return sections.map(section => {
        const [title, ...content] = section.split("\n");
        return `
          <div class="slp-summary-section">
            <h3 class="slp-summary-h">${title.trim()}</h3>
            <p class="slp-summary-p">${content.join("\n").trim().replace(/\n/g, "<br>")}</p>
          </div>`;
      }).join("");
    },

    async stream(text, onUpdate) {
      const { geminiApiKey: API_KEY } = await new Promise(resolve => chrome.storage.sync.get(["geminiApiKey"], resolve));

      if (!text || text.trim().length < 100) return onUpdate(null, "본문 내용이 부족합니다.");
      if (!API_KEY) return onUpdate(null, "[설정 필요] Gemini API 키를 입력해 주세요.");

      try {
        const cleanText = text.split("\n").map(l => l.trim()).filter(l => l.length > 20).slice(0, 40).join("\n");
        const prompt = `다음 웹페이지 본문을 분석하고 사용자가 읽기 좋게 구조화해서 요약해 주세요.\n[지시사항]\n1. 핵심 섹션으로 나누기\n2. '## 소제목' 시작\n3. 한국어로 자연스럽게\n4. 서론 생략, 즉시 시작\n\n본문:\n${cleanText}`;

        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:streamGenerateContent?key=${API_KEY}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
        });

        if (!res.ok) throw new Error(res.status);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let fullText = "";
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const regex = /"text":\s*"((?:[^"\\]|\\.)*)"/g;
          let match;
          let newProcessed = "";

          while ((match = regex.exec(buffer)) !== null) {
            newProcessed += match[1].replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
          }

          if (newProcessed.length > fullText.length) {
            fullText = newProcessed;
            onUpdate(summaryLogic.render(fullText));
          }
        }
      } catch (e) {
        onUpdate(null, `[오류] ${e.message}`);
      }
    }
  };

  // --- Sub-frame Helpers ---
  if (window !== window.top) {
    const frameHelpers = {
      injectStyles() {
        if (document.getElementById("slp-adblock")) return;
        const style = document.createElement("style");
        style.id = "slp-adblock";
        style.textContent = `
          [id*="ad_"],[class*="ad"],[id^="ad-"],[class^="ad-"],[class*="ad_wrap"],[class*="ad_area"],[class*="banner_ad"],
          iframe[src*="doubleclick.net"],iframe[src*="googlesyndication.com"],iframe[src*="ad.naver.com"],
          .nbd_a,.u_auto_play_wrap,#ad_subject,.ad_section,.ad_header,.ad_area_wrap { display: none !important; opacity: 0 !important; width: 0 !important; height: 0 !important; pointer-events: none !important; }
          img,._image_loader,.img_desc img { opacity: 1 !important; visibility: visible !important; display: block !important; min-height: 20px !important; }
        `;
        document.documentElement?.appendChild(style);
      },

      initImageRecovery() {
        const forceLoad = () => {
          document.querySelectorAll('img, source, [data-src], [data-lazy-src], ._image_loader').forEach(el => {
            if (el.getAttribute('loading') === 'lazy') el.removeAttribute('loading');
            ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'lazy-src', 'data-source'].forEach(name => {
              const val = el.getAttribute(name);
              if (val && !val.includes('transparent')) {
                if (el.tagName === 'IMG' || el.tagName === 'SOURCE') {
                  el.src = val;
                  el.removeAttribute('srcset');
                } else {
                  Object.assign(el.style, { backgroundImage: `url("${val}")`, backgroundSize: 'cover' });
                }
              }
            });
            if (el.tagName === 'IMG') Object.assign(el.style, { opacity: '1', visibility: 'visible' });
          });

          document.querySelectorAll('noscript').forEach(ns => {
            if (ns.textContent.includes('<img')) {
              const tmp = document.createElement('div');
              tmp.innerHTML = ns.textContent;
              const hiddenImg = tmp.querySelector('img');
              if (hiddenImg?.src) {
                const newImg = document.createElement('img');
                newImg.src = hiddenImg.src;
                newImg.style.width = '100%';
                ns.parentNode.insertBefore(newImg, ns);
                ns.remove();
              }
            }
          });
        };

        // Use MutationObserver instead of setInterval for efficiency
        const observer = new MutationObserver((mutations) => {
          let shouldUpdate = false;
          for (const m of mutations) {
            if (m.addedNodes.length || m.type === 'attributes') {
              shouldUpdate = true;
              break;
            }
          }
          if (shouldUpdate) forceLoad();
        });

        observer.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-src', 'data-lazy-src'] });
        
        forceLoad();
        window.addEventListener('load', forceLoad);
        setTimeout(forceLoad, 1500);
      }
    };

    frameHelpers.injectStyles();
    if (document.body) frameHelpers.initImageRecovery();
    else window.addEventListener('DOMContentLoaded', frameHelpers.initImageRecovery);

    document.addEventListener("mousedown", (e) => {
      state.mouseDownPos = { x: e.clientX, y: e.clientY };
    }, true);

    document.addEventListener("click", (e) => {
      if (state.isBlocked) return;
      const moveX = Math.abs(e.clientX - state.mouseDownPos.x);
      const moveY = Math.abs(e.clientY - state.mouseDownPos.y);
      if (moveX > CONFIG.MOVE_THRESHOLD || moveY > CONFIG.MOVE_THRESHOLD || window.getSelection()?.toString().length > 0) return;
      if (e.target?.closest?.("a[href]")) return;

      window.top.postMessage({ type: CONFIG.PREVIEW_MESSAGE, url: window.location.href, openInNewTab: !!(e.ctrlKey || e.metaKey) }, "*");
    }, true);
  }

  // --- Shared Event Listeners ---
  document.addEventListener("mousemove", (e) => {
    if (state.isBlocked || state.mouseMovePending) return;
    state.mouseMovePending = true;
    
    requestAnimationFrame(() => {
      state.mouseMovePending = false;
      state.lastMouseX = e.clientX;
      state.lastMouseY = e.clientY;

      const link = utils.getLink(e.target);
      if (link) {
        if (state.lastLink !== link) {
          utils.clearTimer();
          state.lastLink = link;

          if (state.autoHoverEnabled && state.lastAutoOpenedLink !== link) {
            state.hoverTimer = setTimeout(() => {
              if (state.lastLink === link && document.visibilityState === "visible") {
                state.lastAutoOpenedLink = link;
                if (window !== window.top) {
                  window.top.postMessage({ type: "SLP_PREVIEW_SPACE", url: link.href, clientX: state.lastMouseX, clientY: state.lastMouseY }, "*");
                } else if (!state.isOpen) uiManager.open(link.href);
              }
            }, state.autoHoverDelay * 1000);
          }
        }
      } else if (state.lastLink) {
        state.lastLink = null;
        utils.clearTimer();
      }
    });
  }, { capture: true, passive: true });

  document.addEventListener("keydown", (e) => {
    if (state.isBlocked || utils.isEditable(e.target)) return;

    if (e.code === CONFIG.SPACE_KEY) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      if (e.repeat) return;
      utils.clearTimer();
      state.lastAutoOpenedLink = state.lastLink;

      if (window !== window.top) {
        window.top.postMessage({ type: "SLP_PREVIEW_SPACE", url: state.lastLink?.href, clientX: state.lastMouseX, clientY: state.lastMouseY }, "*");
      } else {
        if (state.isOpen) uiManager.close();
        else if (state.lastLink?.href) uiManager.open(state.lastLink.href);
      }
    } else if (e.key === CONFIG.ESC_KEY) {
      if (window !== window.top) window.top.postMessage({ type: "SLP_PREVIEW_ESC" }, "*");
      else if (state.isOpen) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); uiManager.close(); }
    }
  }, true);

  // --- Message Handling (Top Window) ---
  window.addEventListener("message", (e) => {
    if (state.isBlocked) return;

    if (e.data?.type === "SLP_GET_TEXT") {
      if (window !== window.top) {
        const text = document.body.innerText || "";
        const ogImage = document.querySelector('meta[property="og:image"]')?.content;
        const firstLarge = Array.from(document.querySelectorAll('img')).find(img => img.width > 200 && img.height > 100)?.src;
        window.top.postMessage({ type: "SLP_TEXT_RESPONSE", text, image: ogImage || firstLarge || null }, "*");
      }
    } else if (e.data?.type === "SLP_TEXT_RESPONSE" && window === window.top) {
      const summaryContent = document.querySelector(".slp-summary-content");
      const summaryBtn = document.querySelector(".slp-summary-btn");
      const summaryPanel = document.querySelector(".slp-summary-panel");
      let first = true;

      summaryLogic.stream(e.data.text, (html, err) => {
        if (err) {
          if (summaryContent) {
            summaryContent.innerHTML = `<div class="slp-summary-section"><p class="slp-summary-p" style="color:#64748b;text-align:center;margin-top:100px;"><span style="display:block;font-size:24px;font-weight:800;color:#ef4444;margin-bottom:8px;">Error ${err}</span>요청 처리 중 오류가 발생했습니다.</p></div>`;
            summaryPanel?.classList.add("slp-show");
          }
          return;
        }
        if (html && summaryContent) {
          const imgHtml = e.data.image ? `<div class="slp-summary-image-wrap"><img src="${e.data.image}" class="slp-summary-image"></div>` : "";
          summaryContent.innerHTML = imgHtml + html;
          if (first && summaryPanel) { summaryPanel.classList.add("slp-show"); first = false; }
        }
      }).finally(() => {
        if (summaryBtn?.classList.contains("slp-loading")) {
          summaryBtn.classList.remove("slp-loading");
          if (summaryBtn.dataset.originalHtml) summaryBtn.innerHTML = summaryBtn.dataset.originalHtml;
        }
      });
    } else if (window === window.top) {
      if (e.data?.type === "SLP_PREVIEW_SPACE") {
        if (state.isOpen) uiManager.close();
        else {
          if (state.previewFrame && e.source === state.previewFrame.contentWindow) return;
          let { clientX: x, clientY: y, url } = e.data;
          if (url) {
            if (e.source !== window) {
              const frame = Array.from(document.querySelectorAll("iframe")).find(f => f.contentWindow === e.source);
              if (frame) { const r = frame.getBoundingClientRect(); x += r.left; y += r.top; }
            }
            state.lastMouseX = x; state.lastMouseY = y;
            uiManager.open(url);
          }
        }
      } else if (e.data?.type === "SLP_PREVIEW_ESC") {
        if (state.isOpen) uiManager.close();
      } else if (state.isOpen && e.source === state.previewFrame?.contentWindow && e.data?.type === CONFIG.PREVIEW_MESSAGE) {
        const url = e.data.url || state.previewFrame.src;
        uiManager.close();
        if (e.data.openInNewTab) window.open(url, "_blank", "noopener,noreferrer");
        else window.location.href = url;
      }
    }
  });

})();