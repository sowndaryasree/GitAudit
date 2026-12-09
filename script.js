let currentAudit = null;

const LANG_COLORS = ["#38bdf8", "#22c55e", "#f59e0b", "#a855f7", "#f43f5e", "#64748b"];

function parseUsername(raw) {
  const clean = String(raw || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  const match = clean.match(/github\.com\/([^/?#]+)/i);
  return match ? match[1] : clean.replace(/^@/, "");
}

async function fetchGitHubAudit(username) {
  const [userRes, reposRes] = await Promise.all([
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}`),
    fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?per_page=100&sort=updated`)
  ]);

  if (!userRes.ok) {
    throw new Error(userRes.status === 404 ? `User "${username}" not found on GitHub.` : "GitHub API rate limit reached. Try again shortly.");
  }

  const profile = await userRes.json();
  const repos = await reposRes.json();
  const originalRepos = Array.isArray(repos) ? repos.filter((r) => !r.fork) : [];
  const targetRepos = originalRepos.length ? originalRepos : (Array.isArray(repos) ? repos : []);

  const totalStars = targetRepos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
  const withDesc = targetRepos.filter((r) => r.description && r.description.trim().length > 5);
  const withLive = targetRepos.filter((r) => r.homepage && r.homepage.trim().length > 4);
  const withTopics = targetRepos.filter((r) => Array.isArray(r.topics) && r.topics.length > 0);
  const noDescRepos = targetRepos.filter((r) => !r.description || r.description.trim().length <= 5).map((r) => r.name);

  const docPct = targetRepos.length ? Math.round((withDesc.length / targetRepos.length) * 100) : 0;

  // Language breakdown
  const langCounts = {};
  targetRepos.forEach((r) => {
    if (r.language) langCounts[r.language] = (langCounts[r.language] || 0) + 1;
  });
  const sortedLangs = Object.entries(langCounts).sort((a, b) => b[1] - a[1]);
  const primaryLang = sortedLangs[0]?.[0] || "Multi-Language";

  // Accurate Track / Specialization Detection
  const combinedText = targetRepos.map((r) => `${r.name} ${r.description || ""}`).join(" ").toLowerCase();
  const aiKeywords = (combinedText.match(/\b(gnn|neural|machine learning|deep learning|nlp|scam|lstm|ai|ml|dataset|model|pytorch|tensorflow|opencv|mediapipe)\b/g) || []).length;
  const webKeywords = (combinedText.match(/\b(react|frontend|portfolio|html|css|next|web|ui|dashboard|vercel)\b/g) || []).length;
  const sysKeywords = (combinedText.match(/\b(kernel|linux|os|compiler|embedded|driver|firmware|c\+\+|memory|audio)\b/g) || []).length;

  let role = "Software Engineer";
  if (sysKeywords >= 2 || primaryLang === "C" || primaryLang === "C++" || primaryLang === "Rust") {
    role = "Systems & Low-Level Engineer";
  } else if (aiKeywords >= 2 || primaryLang === "Python" || primaryLang === "Jupyter Notebook") {
    role = "AI / ML Engineer";
  } else if (webKeywords >= 2 || primaryLang === "JavaScript" || primaryLang === "TypeScript" || primaryLang === "HTML") {
    role = "Full-Stack / Web Developer";
  } else if (primaryLang === "Java" || primaryLang === "Go") {
    role = "Backend / Systems Engineer";
  }

  // Balanced Readiness & Impact Score (0 - 100)
  let score = 0;
  score += Math.min(25, targetRepos.length * 3.5);                     // Original projects (up to 25)
  score += Math.round((docPct / 100) * 25);                          // Description coverage (up to 25)
  const demoOrImpactPts = totalStars >= 100
    ? 20
    : Math.min(20, (withLive.length * 4) + Math.min(10, totalStars * 2));
  score += demoOrImpactPts;                                          // Live demos or open-source traction (up to 20)
  score += profile.bio ? 10 : 0;                                     // Bio (10)
  score += (profile.blog || profile.company || profile.location) ? 10 : 0; // Profile metadata (10)
  score += Math.min(10, Math.round(Math.log10(totalStars + profile.followers + 1) * 3.5)); // Community reach (up to 10)
  score = Math.min(100, Math.max(8, Math.round(score)));

  // Actionable fixes tailored to profile type
  const fixes = [];
  if (noDescRepos.length > 0) {
    fixes.push(`Add clear descriptions to ${noDescRepos.length} repo(s): ${noDescRepos.slice(0, 3).join(", ")}${noDescRepos.length > 3 ? "..." : ""}.`);
  }
  if (totalStars < 50 && withLive.length < Math.min(3, targetRepos.length)) {
    fixes.push(`Add live demo URLs in the GitHub About section (${withLive.length} of ${targetRepos.length} original repos currently have live links).`);
  }
  if (!profile.bio) {
    fixes.push("Add a concise developer bio highlighting your core tech stack and target roles.");
  }
  if (totalStars < 100 && withTopics.length < Math.ceil(targetRepos.length / 2)) {
    fixes.push("Add repository topic tags (e.g. machine-learning, javascript, python) to improve recruiter search visibility.");
  }
  if (fixes.length === 0) {
    fixes.push(totalStars >= 100
      ? "High-impact open-source profile with strong documentation and community adoption."
      : "Strong recruiter-ready profile: high documentation coverage, live deployments, and clear project focus.");
  }

  // Top original repos ranked by stars + live demo + description
  const topRepos = [...targetRepos]
    .sort((a, b) => {
      const scoreA = (a.stargazers_count * 3) + (a.homepage ? 4 : 0) + (a.description ? 2 : 0);
      const scoreB = (b.stargazers_count * 3) + (b.homepage ? 4 : 0) + (b.description ? 2 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 4);

  return {
    profile,
    score,
    role,
    originalCount: targetRepos.length,
    docPct,
    liveCount: withLive.length,
    totalStars,
    sortedLangs,
    primaryLang,
    fixes: fixes.slice(0, 3),
    noDescRepos,
    topRepos,
    aiKeywords,
    webKeywords
  };
}

function renderSingleAudit(data) {
  currentAudit = data;
  document.getElementById("compareCard").classList.add("hidden");
  const card = document.getElementById("resultCard");
  card.classList.remove("hidden");

  document.getElementById("avatarImg").src = data.profile.avatar_url;
  const link = document.getElementById("profileLink");
  link.textContent = data.profile.name || data.profile.login;
  link.href = data.profile.html_url;

  document.getElementById("roleBadge").textContent = data.role;
  document.getElementById("bioText").textContent = data.profile.bio || `@${data.profile.login} • ${data.profile.public_repos} public repositories`;

  document.getElementById("readinessVal").textContent = `${data.score}/100`;
  document.getElementById("origReposVal").textContent = data.originalCount;
  document.getElementById("docPctVal").textContent = `${data.docPct}%`;
  document.getElementById("liveCountVal").textContent = data.liveCount;
  document.getElementById("starsVal").textContent = data.totalStars.toLocaleString();

  // Language bar
  const totalLangRepos = data.sortedLangs.reduce((s, [, c]) => s + c, 0) || 1;
  document.getElementById("langSummaryText").textContent = `Primary: ${data.primaryLang}`;
  document.getElementById("langBar").innerHTML = data.sortedLangs
    .map(([lang, count], idx) => {
      const pct = ((count / totalLangRepos) * 100).toFixed(1);
      return `<div style="width:${pct}%;background:${LANG_COLORS[idx % LANG_COLORS.length]}" title="${lang}: ${pct}%"></div>`;
    })
    .join("");

  document.getElementById("langLegend").innerHTML = data.sortedLangs
    .slice(0, 5)
    .map(([lang, count], idx) => {
      const pct = Math.round((count / totalLangRepos) * 100);
      return `<span><i class="legend-dot" style="background:${LANG_COLORS[idx % LANG_COLORS.length]}"></i>${lang} ${pct}%</span>`;
    })
    .join("");

  document.getElementById("fixesList").innerHTML = data.fixes.map((f) => `<li>${f}</li>`).join("");

  document.getElementById("topReposList").innerHTML = data.topRepos
    .map((r) => `
      <a class="repo-item" href="${r.html_url}" target="_blank" rel="noopener">
        <div class="repo-title">
          <span>${r.name}</span>
          <span class="muted-small">${r.language || "Code"} &bull; &#9733; ${r.stargazers_count.toLocaleString()}</span>
        </div>
        <p class="repo-desc">${r.description ? r.description.slice(0, 78) : "No description added yet"}</p>
      </a>
    `)
    .join("");

  document.getElementById("askOutput").classList.add("hidden");
  document.getElementById("askInput").value = "";
}

function renderComparison(a, b) {
  document.getElementById("resultCard").classList.add("hidden");
  const card = document.getElementById("compareCard");
  card.classList.remove("hidden");

  document.getElementById("compareTableWrap").innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Metric</th>
          <th>@${a.profile.login}</th>
          <th>@${b.profile.login}</th>
        </tr>
      </thead>
      <tbody>
        <tr><td>Detected Track</td><td>${a.role}</td><td>${b.role}</td></tr>
        <tr><td>Readiness Score</td><td><strong>${a.score}/100</strong></td><td><strong>${b.score}/100</strong></td></tr>
        <tr><td>Original Repositories</td><td>${a.originalCount}</td><td>${b.originalCount}</td></tr>
        <tr><td>Documentation Coverage</td><td>${a.docPct}%</td><td>${b.docPct}%</td></tr>
        <tr><td>Live Deployed Demos</td><td>${a.liveCount}</td><td>${b.liveCount}</td></tr>
        <tr><td>Total Stars</td><td>${a.totalStars.toLocaleString()}</td><td>${b.totalStars.toLocaleString()}</td></tr>
        <tr><td>Primary Language</td><td>${a.primaryLang}</td><td>${b.primaryLang}</td></tr>
      </tbody>
    </table>
  `;
}

async function handleRun() {
  const errEl = document.getElementById("errorBanner");
  const hintEl = document.getElementById("statusHint");
  errEl.classList.add("hidden");

  const user1 = parseUsername(document.getElementById("usernameInput").value);
  const compareOpen = !document.getElementById("compareRow").classList.contains("hidden");
  const user2 = compareOpen ? parseUsername(document.getElementById("compareInput").value) : "";

  if (!user1) {
    errEl.textContent = "Enter a GitHub username or profile link to analyze.";
    errEl.classList.remove("hidden");
    return;
  }

  hintEl.textContent = "Fetching GitHub data...";
  try {
    if (user2) {
      const [audit1, audit2] = await Promise.all([fetchGitHubAudit(user1), fetchGitHubAudit(user2)]);
      renderComparison(audit1, audit2);
    } else {
      const audit1 = await fetchGitHubAudit(user1);
      renderSingleAudit(audit1);
    }
    hintEl.textContent = "";
  } catch (err) {
    hintEl.textContent = "";
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

function answerProfileQuestion() {
  if (!currentAudit) return;
  const q = document.getElementById("askInput").value.toLowerCase().trim();
  const out = document.getElementById("askOutput");
  if (!q) return;

  let reply = "";
  const isMlQuery = /\b(ai|ml|machine learning|deep learning|data)\b/.test(q);
  const isWebQuery = /\b(web|frontend|full stack|fullstack|react)\b/.test(q);

  if (isMlQuery) {
    const hasMlEvidence = currentAudit.role.includes("AI") || currentAudit.aiKeywords >= 2;
    reply = hasMlEvidence
      ? `Yes — @${currentAudit.profile.login} is a strong fit for AI/ML roles (${currentAudit.score}/100 readiness), backed by ${currentAudit.aiKeywords} AI/ML project signals, ${currentAudit.liveCount} deployed demos, and ${currentAudit.docPct}% documentation.`
      : `@${currentAudit.profile.login}'s repositories primarily focus on ${currentAudit.role} (${currentAudit.primaryLang}) rather than AI/ML.`;
  } else if (isWebQuery) {
    const hasWebEvidence = currentAudit.role.includes("Web") || currentAudit.webKeywords >= 2 || currentAudit.liveCount >= 2;
    reply = hasWebEvidence
      ? `Yes — @${currentAudit.profile.login} demonstrates strong Web/Full-Stack capability with ${currentAudit.liveCount} live deployed web apps and ${currentAudit.primaryLang} as a primary language.`
      : `@${currentAudit.profile.login} leans toward ${currentAudit.role} with fewer public frontend deployments.`;
  } else if (/(ready|internship|job|hire|placement|suitable)/.test(q)) {
    reply = currentAudit.score >= 75
      ? `Yes — @${currentAudit.profile.login} is internship-ready at ${currentAudit.score}/100 (${currentAudit.role}), with ${currentAudit.liveCount} live project(s) and ${currentAudit.docPct}% repository documentation.`
      : `Nearly ready (${currentAudit.score}/100): ${currentAudit.fixes.join(" ")}`;
  } else if (/(fix|missing|improve|weak|clean)/.test(q)) {
    reply = currentAudit.noDescRepos.length
      ? `Repositories missing descriptions: ${currentAudit.noDescRepos.join(", ")}. ${currentAudit.fixes.join(" ")}`
      : currentAudit.fixes.join(" ");
  } else if (/(lang|stack|skill|tech)/.test(q)) {
    const langs = currentAudit.sortedLangs.map(([l, c]) => `${l} (${c})`).join(", ");
    reply = `Primary track: ${currentAudit.role}. Languages across original repositories: ${langs || "None detected"}.`;
  } else {
    reply = `@${currentAudit.profile.login} is classified as ${currentAudit.role} (${currentAudit.score}/100 readiness) with ${currentAudit.originalCount} original repos, ${currentAudit.liveCount} live demos, and ${currentAudit.totalStars.toLocaleString()} stars.`;
  }

  out.textContent = reply;
  out.classList.remove("hidden");
}

function resetUI() {
  document.getElementById("usernameInput").value = "";
  document.getElementById("compareInput").value = "";
  document.getElementById("compareRow").classList.add("hidden");
  document.getElementById("resultCard").classList.add("hidden");
  document.getElementById("compareCard").classList.add("hidden");
  document.getElementById("errorBanner").classList.add("hidden");
  currentAudit = null;
  document.getElementById("usernameInput").focus();
}

document.getElementById("analyzeBtn").addEventListener("click", handleRun);
document.getElementById("usernameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleRun();
});
document.getElementById("compareInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") handleRun();
});

document.getElementById("toggleCompareBtn").addEventListener("click", () => {
  document.getElementById("compareRow").classList.toggle("hidden");
});

document.querySelectorAll(".sample-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById("usernameInput").value = btn.dataset.user;
    document.getElementById("compareRow").classList.add("hidden");
    handleRun();
  });
});

document.getElementById("askBtn").addEventListener("click", answerProfileQuestion);
document.getElementById("askInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") answerProfileQuestion();
});

document.getElementById("resetBtn").addEventListener("click", resetUI);
document.getElementById("resetCompareBtn").addEventListener("click", resetUI);

document.getElementById("saveCardBtn").addEventListener("click", () => {
  if (!currentAudit) return;
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#090d16";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 20px Segoe UI, sans-serif";
  ctx.fillText("GitAudit — Developer Readiness Scorecard", 36, 52);

  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 26px Segoe UI, sans-serif";
  ctx.fillText(`@${currentAudit.profile.login} • ${currentAudit.score}/100`, 36, 98);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "15px Segoe UI, sans-serif";
  ctx.fillText(`${currentAudit.role} | ${currentAudit.originalCount} Original Repos | ${currentAudit.docPct}% Documented | ${currentAudit.liveCount} Live Demos`, 36, 132);

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "14px Segoe UI, sans-serif";
  currentAudit.fixes.forEach((fix, i) => {
    ctx.fillText(`• ${fix.slice(0, 84)}`, 36, 182 + i * 32);
  });

  const a = document.createElement("a");
  a.download = `${currentAudit.profile.login}-gitaudit.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
});