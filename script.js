const API_BASE = ""; // Same origin when served with server.js
let authMode = "login";
let lastAudioUrl = "";

const ttsInput = document.getElementById("ttsInput");
const charCount = document.getElementById("charCount");

function updateCharCounter() {
  if (!ttsInput || !charCount) return;
  charCount.textContent = `${ttsInput.value.length} / 5,000 characters`;
}

if (ttsInput) {
  ttsInput.addEventListener("input", updateCharCounter);
  updateCharCounter();
}

function getToken() {
  return localStorage.getItem("sv_token");
}

function openAuthModal(mode = "login") {
  authMode = mode;
  const isSignup = mode === "signup";
  const fullNameInput = document.getElementById("fullNameInput");

  document.getElementById("modalTitle").textContent = isSignup
    ? "Create Free Account"
    : "Login to SonicVoice AI";
  document.getElementById("modalSubtitle").textContent = isSignup
    ? "Get 3 minutes/day free for 5 days after email verification."
    : "Sign in to generate voices and view your history.";

  if (fullNameInput) {
    fullNameInput.style.display = isSignup ? "block" : "none";
    fullNameInput.required = isSignup;
  }

  document.getElementById("authSubmitBtn").textContent = isSignup ? "Sign Up Free" : "Login";
  document.getElementById("authSwitchText").textContent = isSignup
    ? "Already have an account?"
    : "New to SonicVoice AI?";
  document.getElementById("authSwitchLink").textContent = isSignup
    ? "Login"
    : "Create Free Account";
  document.getElementById("authModal").classList.add("open");
}

function closeAuthModal() {
  const modal = document.getElementById("authModal");
  if (modal) modal.classList.remove("open");
}

function toggleAuthMode(e) {
  e.preventDefault();
  openAuthModal(authMode === "login" ? "signup" : "login");
}

async function submitAuthForm(e) {
  e.preventDefault();
  const email = document.getElementById("emailInput").value.trim();
  const password = document.getElementById("passwordInput").value;
  const fullNameEl = document.getElementById("fullNameInput");
  const fullName = fullNameEl ? fullNameEl.value.trim() : "";

  const endpoint = authMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
  const payload = authMode === "signup" ? { fullName, email, password } : { email, password };

  try {
    const res = await fetch(`${API_BASE}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Authentication failed.");

    if (authMode === "signup") {
      alert(data.message || "Registered! Please check your email to verify your account.");
      openAuthModal("login");
    } else {
      localStorage.setItem("sv_token", data.token);
      closeAuthModal();
      await loadAccountState();
    }
  } catch (err) {
    alert("Unable to connect to server. Ensure server.js is running.");
  }
}

async function loadAccountState() {
  const token = getToken();
  if (!token) return;

  try {
    const res = await fetch(`${API_BASE}/api/account/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      localStorage.removeItem("sv_token");
      return;
    }
    const acc = await res.json();
    const initials = (acc.userName || "U").slice(0, 2).toUpperCase();

    const navUserName = document.getElementById("navUserName");
    const navPlanLabel = document.getElementById("navPlanLabel");
    const sideAvatar = document.getElementById("sideAvatar");
    const sideUserName = document.getElementById("sideUserName");
    const sideUserStatus = document.getElementById("sideUserStatus");

    if (navUserName) navUserName.textContent = acc.userName || "User";
    if (navPlanLabel) navPlanLabel.textContent = acc.currentPlan || "Free Plan";
    if (sideAvatar) sideAvatar.textContent = initials;
    if (sideUserName) sideUserName.textContent = acc.userName || "User";
    if (sideUserStatus) {
      sideUserStatus.textContent = acc.emailVerified ? "Verified Account" : "Verify Email Required";
    }

    const usedSeconds = Number(acc.dailyUsedSeconds || 0);
    const limitSeconds = Number(acc.dailyLimitSeconds || 180);
    const usedMin = (usedSeconds / 60).toFixed(1);
    const limitMin = (limitSeconds / 60).toFixed(0);
    const pct = limitSeconds > 0 ? Math.min(100, (usedSeconds / limitSeconds) * 100) : 0;

    const quotaText = document.getElementById("quotaText");
    const quotaFill = document.getElementById("quotaFill");
    const planSubText = document.getElementById("planSubText");

    if (quotaText) quotaText.textContent = `${usedMin} / ${limitMin} min`;
    if (quotaFill) quotaFill.style.width = `${pct}%`;
    if (planSubText) planSubText.textContent = `${acc.currentPlan || "Free Plan"} • ${limitMin} min/day`;

    const sideAction = document.getElementById("sideAuthAction");
    if (sideAction) {
      sideAction.textContent = "🚪 Logout";
      sideAction.onclick = (e) => {
        e.preventDefault();
        localStorage.removeItem("sv_token");
        location.reload();
      };
    }
  } catch (_) {}
}

async function handleGenerateVoice() {
  const token = getToken();
  if (!token) {
    openAuthModal("login");
    return;
  }

  const text = ttsInput ? ttsInput.value.trim() : "";
  if (!text) return alert("Please enter text to generate voice.");

  const btn = document.getElementById("generateBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Generating...";
  }

  try {
    const res = await fetch(`${API_BASE}/api/voice/generate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        text,
        language: document.getElementById("langSelect").value,
        voice: document.getElementById("voiceSelect").value,
        style: document.getElementById("styleSelect").value,
        speed: document.getElementById("speedSelect").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "Voice generation failed.");
    } else {
      lastAudioUrl = data.audioUrl;
      const audioEl = document.getElementById("audioElement");
      if (audioEl) audioEl.src = data.audioUrl;

      const dur = Number(data.generation?.duration_seconds || 0);
      const mins = Math.floor(dur / 60);
      const secs = String(dur % 60).padStart(2, "0");

      const audioProgress = document.getElementById("audioProgress");
      const audioTimer = document.getElementById("audioTimer");
      if (audioProgress) audioProgress.style.width = "100%";
      if (audioTimer) audioTimer.textContent = `0:00 / ${mins}:${secs}`;

      await loadAccountState();
    }
  } catch (err) {
    alert("Server connection error.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "✨ Generate Voice";
    }
  }
}

function selectPresetVoice(gender, style, cardEl) {
  document.querySelectorAll(".voice-card").forEach((c) => c.classList.remove("selected"));
  if (cardEl) cardEl.classList.add("selected");
  const voiceSelect = document.getElementById("voiceSelect");
  const styleSelect = document.getElementById("styleSelect");
  if (voiceSelect) voiceSelect.value = gender;
  if (styleSelect) styleSelect.value = style;
  const studio = document.getElementById("studio");
  if (studio) studio.scrollIntoView({ behavior: "smooth" });
}

function playSample(voiceName) {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
    const isHindiVoice = ["Hindi", "Ananya", "Aarav"].includes(voiceName);
    const utter = new SpeechSynthesisUtterance(
      isHindiVoice
        ? "Namaste! Welcome to SonicVoice AI."
        : "Hello! Experience natural human-like speech with SonicVoice AI."
    );
    utter.lang = isHindiVoice ? "hi-IN" : "en-US";
    window.speechSynthesis.speak(utter);
  }
}

function toggleAudio() {
  const audioEl = document.getElementById("audioElement");
  const playBtn = document.getElementById("playPauseBtn");
  if (!lastAudioUrl || !audioEl) {
    playSample("Preview");
    return;
  }
  if (audioEl.paused) {
    audioEl.play();
    if (playBtn) playBtn.textContent = "❚❚";
  } else {
    audioEl.pause();
    if (playBtn) playBtn.textContent = "▶";
  }
}

function downloadAudio(e) {
  if (!lastAudioUrl) {
    e.preventDefault();
    alert("Generate a voice first to download the MP3 file.");
    return;
  }
  e.currentTarget.href = lastAudioUrl;
  e.currentTarget.setAttribute("download", "sonicvoice-output.mp3");
}

function requireLoginNotice(e) {
  if (!getToken()) {
    e.preventDefault();
    openAuthModal("login");
  }
}

async function startCheckout(planCode) {
  const token = getToken();
  if (!token) return openAuthModal("login");

  try {
    const res = await fetch(`${API_BASE}/api/payments/create-order`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ planCode }),
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error || "Payment checkout is currently unavailable.");
    alert(`Razorpay Order Created: ${data.orderId} (₹${data.amount / 100})`);
  } catch (err) {
    alert("Unable to start checkout.");
  }
}

const authModalEl = document.getElementById("authModal");
if (authModalEl) {
  authModalEl.addEventListener("click", (event) => {
    if (event.target === authModalEl) closeAuthModal();
  });
}

const newsletterForm = document.querySelector(".newsletter-form");
if (newsletterForm) {
  newsletterForm.addEventListener("submit", (event) => {
    event.preventDefault();
    alert("Subscribed to SonicVoice AI updates!");
  });
}

loadAccountState();
