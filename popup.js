document.addEventListener("DOMContentLoaded", async () => {
    const el = {
        currentDomain: document.getElementById("current-domain"),
        toggleSite: document.getElementById("toggle-site"),
        toggleHover: document.getElementById("toggle-hover"),
        hoverSettings: document.getElementById("hover-settings"),
        hoverDelaySlider: document.getElementById("hover-delay-slider"),
        hoverDelayValue: document.getElementById("hover-delay-value"),
        blockedDomainsList: document.getElementById("blocked-domains"),
        geminiApiKeyInput: document.getElementById("gemini-api-key"),
        saveApiKeyBtn: document.getElementById("save-api-key")
    };

    let currentHostname = "";
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (tab?.url) {
        try {
            currentHostname = new URL(tab.url).hostname || "시스템 페이지";
        } catch(e) {
            currentHostname = "알 수 없음";
        }
    } else {
        currentHostname = "정보 없음";
    }

    el.currentDomain.textContent = currentHostname;

    // Batch load initial state
    const state = await chrome.storage.sync.get({
        blockedDomains: ["youtube.com"],
        autoHoverEnabled: false,
        autoHoverDelay: 2.0,
        geminiApiKey: ""
    });

    // Initialize UI
    el.geminiApiKeyInput.value = state.geminiApiKey;
    el.toggleSite.checked = !state.blockedDomains.includes(currentHostname);
    
    const updateHoverUI = (enabled, delay) => {
        el.toggleHover.checked = enabled;
        el.hoverDelaySlider.value = delay;
        el.hoverDelayValue.textContent = `${delay.toFixed(1)}초`;
        el.hoverSettings.style.display = enabled ? "block" : "none";
    };
    updateHoverUI(state.autoHoverEnabled, state.autoHoverDelay);

    // Event Handlers
    el.toggleSite.onchange = async () => {
        const invalidHostnames = ["알 수 없음", "시스템 페이지", "정보 없음"];
        if (invalidHostnames.includes(currentHostname)) {
            el.toggleSite.checked = !el.toggleSite.checked;
            return;
        }

        const data = await chrome.storage.sync.get({ blockedDomains: ["youtube.com"] });
        let list = data.blockedDomains;

        if (el.toggleSite.checked) list = list.filter(d => d !== currentHostname);
        else if (!list.includes(currentHostname)) list.push(currentHostname);

        await chrome.storage.sync.set({ blockedDomains: list });
        renderBlockedList(list);
    };

    el.toggleHover.onchange = () => {
        const enabled = el.toggleHover.checked;
        chrome.storage.sync.set({ autoHoverEnabled: enabled });
        el.hoverSettings.style.display = enabled ? "block" : "none";
    };

    el.hoverDelaySlider.oninput = (e) => {
        el.hoverDelayValue.textContent = `${parseFloat(e.target.value).toFixed(1)}초`;
    };

    el.hoverDelaySlider.onchange = (e) => {
        chrome.storage.sync.set({ autoHoverDelay: parseFloat(e.target.value) });
    };

    const renderBlockedList = (list) => {
        el.blockedDomainsList.innerHTML = list.length === 0 
            ? "<li><span style='color:#ccc;'>차단된 사이트가 없습니다.</span></li>" 
            : "";
        
        list.forEach(domain => {
            const li = document.createElement("li");
            li.innerHTML = `<span>${domain}</span><button>삭제</button>`;
            li.querySelector("button").onclick = async () => {
                const data = await chrome.storage.sync.get({ blockedDomains: ["youtube.com"] });
                const newList = data.blockedDomains.filter(d => d !== domain);
                await chrome.storage.sync.set({ blockedDomains: newList });
                renderBlockedList(newList);
                if (domain === currentHostname) el.toggleSite.checked = true;
            };
            el.blockedDomainsList.appendChild(li);
        });
    };
    renderBlockedList(state.blockedDomains);

    el.saveApiKeyBtn.onclick = async () => {
        const key = el.geminiApiKeyInput.value.trim();
        await chrome.storage.sync.set({ geminiApiKey: key });
        
        const originalText = el.saveApiKeyBtn.textContent;
        el.saveApiKeyBtn.textContent = "저장됨!";
        el.saveApiKeyBtn.style.background = "#4CAF50";
        setTimeout(() => {
            el.saveApiKeyBtn.textContent = originalText;
            el.saveApiKeyBtn.style.background = "#2196F3";
        }, 1500);
    };
});


