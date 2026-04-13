(() => {
  if (window.__slp_loaded) return;
  window.__slp_loaded = true;

  let isBlocked = false;
  const currentHostname = window.location.hostname;

  let autoHoverEnabled = false;
  let autoHoverDelay = 2.0;

  try {
    chrome.storage.sync.get(["blockedDomains", "autoHoverEnabled", "autoHoverDelay"], (result) => {
      isBlocked = (result.blockedDomains || ["youtube.com"]).includes(currentHostname);
      autoHoverEnabled = result.autoHoverEnabled || false;
      if (result.autoHoverDelay) autoHoverDelay = result.autoHoverDelay;
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync") {
        if (changes.blockedDomains) {
          isBlocked = changes.blockedDomains.newValue.includes(currentHostname);
        }
        if (changes.autoHoverEnabled) {
          autoHoverEnabled = changes.autoHoverEnabled.newValue;
        }
        if (changes.autoHoverDelay) {
          autoHoverDelay = changes.autoHoverDelay.newValue;
        }
      }
    });
  } catch (e) { }

  const PREVIEW_MESSAGE = "SLP_IFRAME_NON_LINK_CLICK";
  const SPACE_KEY = "Space";
  const ESC_KEY = "Escape";

  function isEditableTarget(target) {
    const tag = (target?.tagName || "").toLowerCase();
    return (
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      !!target?.isContentEditable
    );
  }

  function getLinkFromTarget(target) {
    return target?.closest?.("a[href]") || null;
  }

  // --- Shared state across top window and iframes ---
  let lastLink = null;
  let lastMouseX = 0;
  let lastMouseY = 0;

  // --- Top window only state ---
  let overlay = null;
  let previewWindow = null;
  let previewFrame = null;
  let isOpen = false;



  function rememberLink(link) {
    if (!link?.href) return;
    if (lastLink === link) return;
    lastLink = link;
  }

  let hoverTimer = null;
  let lastAutoOpenedLink = null;

  function clearHoverTimer() {
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
  }

  function triggerOpenPreview(url) {
    if (window !== window.top) {
      window.top.postMessage(
        {
          type: "SLP_PREVIEW_SPACE",
          url: url,
          clientX: lastMouseX,
          clientY: lastMouseY
        },
        "*"
      );
    } else {
      if (!isOpen) {
        openPreview(url);
      }
    }
  }

  let mouseMovePending = false;
  document.addEventListener(
    "mousemove",
    (e) => {
      if (isBlocked) return;
      if (mouseMovePending) return;

      const clientX = e.clientX;
      const clientY = e.clientY;
      const target = e.target;

      mouseMovePending = true;
      requestAnimationFrame(() => {
        mouseMovePending = false;
        lastMouseX = clientX;
        lastMouseY = clientY;

        const link = getLinkFromTarget(target);
        if (link) {
          if (lastLink !== link) {
            clearHoverTimer();
            rememberLink(link);

            if (autoHoverEnabled && lastAutoOpenedLink !== link) {
              hoverTimer = setTimeout(() => {
                if (lastLink === link && document.visibilityState === "visible") {
                  lastAutoOpenedLink = link;
                  triggerOpenPreview(link.href);
                }
              }, autoHoverDelay * 1000);
            }
          }
        } else {
          if (lastLink) {
            lastLink = null;
            clearHoverTimer();
          }
        }
      });
    },
    { capture: true, passive: true }
  );

  // For clicks, we ONLY want to track them inside iframes (for the preview iframe logic)
  if (window !== window.top) {

    // 팝업 내부의 광고 요소 숨기기 (CSS Injection)
    const injectAdBlockCSS = () => {
      if (document.getElementById("slp-adblock")) return;
      const style = document.createElement("style");
      style.id = "slp-adblock";
      style.textContent = `
        [id*="ad_"][class*="ad"], 
        [id^="ad-"], [class^="ad-"],
        [class*="ad_wrap"], 
        [class*="ad_area"], 
        [class*="banner_ad"],
        iframe[src*="doubleclick.net"],
        iframe[src*="googlesyndication.com"],
        iframe[src*="ad.naver.com"],
        .nbd_a, .u_auto_play_wrap, 
        #ad_subject, .ad_section
        {
          display: none !important;
          opacity: 0 !important;
          width: 0 !important;
          height: 0 !important;
          pointer-events: none !important;
        }
      `;
      if (document.documentElement) {
        document.documentElement.appendChild(style);
      }
    };
    injectAdBlockCSS();

    document.addEventListener(
      "click",
      (e) => {
        if (isBlocked) return;
        const link = e.target?.closest?.("a[href]");
        if (link) return;

        window.top.postMessage(
          {
            type: PREVIEW_MESSAGE,
            url: window.location.href,
            openInNewTab: !!(e.ctrlKey || e.metaKey)
          },
          "*"
        );
      },
      true
    );
  }

  // Handle keydown for ALL frames
  document.addEventListener(
    "keydown",
    (e) => {
      if (isBlocked) return;
      if (isEditableTarget(e.target)) return;

      if (e.code === SPACE_KEY) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (e.repeat) return;

        clearHoverTimer();
        lastAutoOpenedLink = lastLink;

        if (window !== window.top) {
          window.top.postMessage(
            {
              type: "SLP_PREVIEW_SPACE",
              url: lastLink?.href,
              clientX: lastMouseX,
              clientY: lastMouseY
            },
            "*"
          );
        } else {
          if (isOpen) {
            closePreview();
            return;
          }

          if (!lastLink?.href) {
            return;
          }

          openPreview(lastLink.href);
        }
        return;
      }

      if (e.key === ESC_KEY) {
        if (window !== window.top) {
          window.top.postMessage({ type: "SLP_PREVIEW_ESC" }, "*");
        } else {
          if (isOpen) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            closePreview();
          }
        }
      }
    },
    true
  );

  // --- Top Windows Only Functions ---
  function ensureOverlay() {
    if (overlay) return;

    overlay = document.createElement("div");
    overlay.className = "slp-overlay";
    overlay.innerHTML = `
      <div class="slp-window">
        <iframe class="slp-iframe" src="about:blank"></iframe>
      </div>
    `;

    previewWindow = overlay.querySelector(".slp-window");
    previewFrame = overlay.querySelector(".slp-iframe");

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closePreview();
    });

    document.documentElement.appendChild(overlay);
  }

  function positionWindowNearCursor() {
    if (!previewWindow) return;

    const gap = 6;
    const margin = 12;

    const width = previewWindow.offsetWidth || 720;
    const height = previewWindow.offsetHeight || 880;

    let left = lastMouseX + gap;
    if (left + width + margin > window.innerWidth) {
      left = lastMouseX - gap - width;
    }

    const centerTop = (window.innerHeight - height) / 2;
    let top = Math.round(centerTop * 0.8 + lastMouseY * 0.2);

    if (top + height + margin > window.innerHeight) {
      top = window.innerHeight - height - margin;
    }
    if (top < margin) top = margin;

    if (left < margin) left = margin;
    if (left + width + margin > window.innerWidth) {
      left = window.innerWidth - width - margin;
    }

    previewWindow.style.left = `${left}px`;
    previewWindow.style.top = `${top}px`;
    previewWindow.style.right = "auto";
  }

  function openPreview(url) {
    if (!url) return;
    if (window !== window.top) return;

    ensureOverlay();

    let finalUrl = url;
    try {
      const parsed = new URL(url);
      parsed.searchParams.set("slp_cb", Date.now());
      finalUrl = parsed.toString();
    } catch (e) {
      finalUrl = url + (url.includes("?") ? "&" : "?") + "slp_cb=" + Date.now();
    }

    previewFrame.src = finalUrl;
    positionWindowNearCursor();

    requestAnimationFrame(() => {
      overlay.classList.add("slp-show");
      isOpen = true;
    });
  }

  function closePreview() {
    if (window !== window.top) return;
    if (!overlay) return;

    overlay.classList.remove("slp-show");
    isOpen = false;

    if (document.activeElement === previewFrame) {
      previewFrame.blur();
      window.focus();
    }

    setTimeout(() => {
      if (!isOpen && previewFrame) {
        previewFrame.src = "about:blank";
      }
    }, 220);
  }

  // Handle messages in the top window
  if (window === window.top) {
    window.addEventListener("message", (e) => {
      if (e.data?.type === "SLP_PREVIEW_SPACE") {
        if (isOpen) {
          closePreview();
        } else {
          // Ignore space pressed within the preview iframe itself
          if (previewFrame && e.source === previewFrame.contentWindow) return;

          const url = e.data.url;
          if (url) {
            let absoluteX = e.data.clientX;
            let absoluteY = e.data.clientY;

            if (e.source !== window) {
              try {
                const iframes = document.querySelectorAll("iframe");
                for (const iframe of iframes) {
                  if (iframe.contentWindow === e.source) {
                    const rect = iframe.getBoundingClientRect();
                    absoluteX += rect.left;
                    absoluteY += rect.top;
                    break;
                  }
                }
              } catch (err) { }
            }

            lastMouseX = absoluteX;
            lastMouseY = absoluteY;
            openPreview(url);
          }
        }
        return;
      }

      if (e.data?.type === "SLP_PREVIEW_ESC") {
        if (isOpen) closePreview();
        return;
      }

      if (!isOpen) return;
      if (!previewFrame || e.source !== previewFrame.contentWindow) return;

      if (e.data?.type === PREVIEW_MESSAGE) {
        const url = e.data.url || previewFrame.src;
        const openInNewTab = !!e.data.openInNewTab;

        closePreview();

        if (openInNewTab) {
          window.open(url, "_blank", "noopener,noreferrer");
        } else {
          window.location.href = url;
        }
      }
    });
  }
})();