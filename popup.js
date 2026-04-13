document.addEventListener("DOMContentLoaded", async () => {
    const currentDomainEl = document.getElementById("current-domain");
    const toggleSite = document.getElementById("toggle-site");
    const toggleHover = document.getElementById("toggle-hover");
    const hoverSettings = document.getElementById("hover-settings");
    const hoverDelaySlider = document.getElementById("hover-delay-slider");
    const hoverDelayValue = document.getElementById("hover-delay-value");
    const blockedDomainsList = document.getElementById("blocked-domains");

    let currentHostname = "";

    // Load current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url) {
        try {
            const url = new URL(tab.url);
            currentHostname = url.hostname;
            // Handle cases where hostname is empty e.g. chrome:// extensions
            if (!currentHostname) {
                currentHostname = "시스템 페이지";
            }
        } catch(e) {
            currentHostname = "알 수 없음";
        }
    } else {
        currentHostname = "정보 없음";
    }

    currentDomainEl.textContent = currentHostname;

    const { 
        blockedDomains = ["youtube.com"],
        autoHoverEnabled = false,
        autoHoverDelay = 2.0
    } = await chrome.storage.sync.get(["blockedDomains", "autoHoverEnabled", "autoHoverDelay"]);

    if (currentHostname && blockedDomains.includes(currentHostname)) {
        // Disabled on this site
        toggleSite.checked = false;
    } else {
        // Enabled on this site
        toggleSite.checked = true;
    }

    // Toggle event listener
    toggleSite.addEventListener("change", async () => {
        if (!currentHostname || currentHostname === "알 수 없음" || currentHostname === "시스템 페이지") {
            // Revert state if we can't change it
            toggleSite.checked = !toggleSite.checked;
            return;
        }

        let { blockedDomains = ["youtube.com"] } = await chrome.storage.sync.get(["blockedDomains"]);
        
        if (toggleSite.checked) {
            // Remove from blocked domains
            blockedDomains = blockedDomains.filter(domain => domain !== currentHostname);
        } else {
            // Add to blocked domains
            if (!blockedDomains.includes(currentHostname)) {
                blockedDomains.push(currentHostname);
            }
        }

        await chrome.storage.sync.set({ blockedDomains });
        renderBlockedList(blockedDomains);
    });

    function renderHoverSettings(enabled, delay) {
        toggleHover.checked = enabled;
        hoverDelaySlider.value = delay;
        hoverDelayValue.textContent = delay.toFixed(1) + "초";
        hoverSettings.style.display = enabled ? "block" : "none";
    }

    renderHoverSettings(autoHoverEnabled, autoHoverDelay);

    toggleHover.addEventListener("change", async () => {
        const isEnabled = toggleHover.checked;
        await chrome.storage.sync.set({ autoHoverEnabled: isEnabled });
        hoverSettings.style.display = isEnabled ? "block" : "none";
    });

    hoverDelaySlider.addEventListener("input", (e) => {
        const val = parseFloat(e.target.value);
        hoverDelayValue.textContent = val.toFixed(1) + "초";
    });

    hoverDelaySlider.addEventListener("change", async (e) => {
        const val = parseFloat(e.target.value);
        await chrome.storage.sync.set({ autoHoverDelay: val });
    });

    function renderBlockedList(list) {
        blockedDomainsList.innerHTML = "";
        
        if (list.length === 0) {
            blockedDomainsList.innerHTML = "<li><span style='color:#ccc;'>차단된 사이트가 없습니다.</span></li>";
            return;
        }

        list.forEach(domain => {
            const li = document.createElement("li");
            const span = document.createElement("span");
            span.textContent = domain;
            const btn = document.createElement("button");
            btn.textContent = "삭제";
            btn.onclick = async () => {
                let { blockedDomains = ["youtube.com"] } = await chrome.storage.sync.get(["blockedDomains"]);
                blockedDomains = blockedDomains.filter(d => d !== domain);
                await chrome.storage.sync.set({ blockedDomains });
                renderBlockedList(blockedDomains);
                
                // If the removed domain is the current one, update the toggle
                if (domain === currentHostname) {
                    toggleSite.checked = true;
                }
            };
            li.appendChild(span);
            li.appendChild(btn);
            blockedDomainsList.appendChild(li);
        });
    }

    renderBlockedList(blockedDomains);
});
