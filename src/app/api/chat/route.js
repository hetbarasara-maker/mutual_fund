import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

let schemeCache = null;
let lastCacheTime = 0;
const CACHE_TTL = 1000 * 60 * 60 * 12; // 12 hours

function getEnvVar(name) {
  const fromProcess = process.env[name]?.trim();
  if (fromProcess) return fromProcess;

  try {
    const envPath = path.join(process.cwd(), ".env.local");
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        if (key === name) {
          return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
        }
      }
    }
  } catch {
    // Ignore file read errors
  }
  return "";
}

async function getAllSchemes() {
  const now = Date.now();
  if (schemeCache && now - lastCacheTime < CACHE_TTL) {
    return schemeCache;
  }

  const res = await fetch("https://api.mfapi.in/mf", {
    next: { revalidate: 43200 },
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch scheme list (${res.status})`);
  }

  const data = await res.json();
  if (Array.isArray(data)) {
    const uniqueMap = new Map();
    for (const item of data) {
      if (item && item.schemeCode) {
        uniqueMap.set(String(item.schemeCode).trim(), {
          schemeCode: String(item.schemeCode).trim(),
          schemeName: item.schemeName || "",
        });
      }
    }
    schemeCache = Array.from(uniqueMap.values());
    lastCacheTime = now;
  } else {
    schemeCache = [];
  }

  return schemeCache;
}

function parseNavDate(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.split("-");
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy) return null;
  return new Date(yyyy, mm - 1, dd);
}

function calcCAGR(latestNav, oldNav, years) {
  if (!latestNav || !oldNav || oldNav <= 0 || years <= 0) return null;
  return (Math.pow(latestNav / oldNav, 1 / years) - 1) * 100;
}

async function getFundDetails(schemeCode) {
  try {
    const res = await fetch(`https://api.mfapi.in/mf/${schemeCode}`, {
      next: { revalidate: 3600 },
    });
    if (!res.ok) return null;

    const data = await res.json();
    if (!data?.meta || !Array.isArray(data?.data) || data.data.length === 0) {
      return null;
    }

    const navHistory = data.data;
    const latest = navHistory[0];
    const latestNav = parseFloat(latest.nav);
    const latestDate = parseNavDate(latest.date);

    const findReturn = (years) => {
      if (!latestDate) return null;
      const target = new Date(latestDate);
      target.setFullYear(target.getFullYear() - years);

      const entry = navHistory.find((item) => {
        const d = parseNavDate(item.date);
        return d && d <= target;
      });

      if (!entry) return null;
      const oldNav = parseFloat(entry.nav);
      const cagr = calcCAGR(latestNav, oldNav, years);
      return cagr !== null ? Number(cagr.toFixed(2)) : null;
    };

    return {
      schemeCode: String(data.meta.scheme_code || schemeCode),
      schemeName: data.meta.scheme_name,
      fundHouse: data.meta.fund_house,
      schemeType: data.meta.scheme_type,
      schemeCategory: data.meta.scheme_category,
      latestNav: isNaN(latestNav) ? null : latestNav,
      latestDate: latest.date,
      returns: {
        "1Y": findReturn(1),
        "3Y": findReturn(3),
        "5Y": findReturn(5),
      },
    };
  } catch {
    return null;
  }
}

function extractSearchKeywords(text) {
  const stopWords = new Set([
    "what", "is", "the", "best", "top", "good", "mutual", "fund", "funds",
    "scheme", "schemes", "tell", "me", "about", "show", "find", "search",
    "give", "list", "some", "of", "for", "in", "on", "to", "and", "or",
    "how", "much", "return", "returns", "nav", "price", "value", "check",
    "ka", "ke", "ki", "ko", "kya", "hai", "hain", "batao", "dikhao",
    "kaunsa", "konsa", "acha", "accha", "karo", "chahiye", "mujhe", "iss",
    "this", "analyze", "details", "detail", "info", "information", "please",
    "plan", "compare", "vs", "versus", "between", "should", "i", "invest", "buy",
  ]);

  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

async function searchMatchingFunds(query, limit = 5) {
  const schemes = await getAllSchemes();
  const codeMatch = query.match(/\b\d{5,7}\b/);

  if (codeMatch) {
    const exact = schemes.find((s) => s.schemeCode === codeMatch[0]);
    if (exact) return [exact];
  }

  const keywords = extractSearchKeywords(query);
  if (keywords.length === 0) return [];

  const scored = [];
  for (const s of schemes) {
    const nameLower = s.schemeName.toLowerCase();
    let matches = 0;
    for (const kw of keywords) {
      if (nameLower.includes(kw)) matches++;
    }
    if (matches > 0) {
      let score = matches * 10;
      if (nameLower.includes("direct")) score += 3;
      if (nameLower.includes("growth")) score += 2;
      if (matches === keywords.length) score += 5;
      scored.push({ ...s, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.schemeName.localeCompare(b.schemeName));
  return scored.slice(0, limit).map(({ schemeCode, schemeName }) => ({
    schemeCode,
    schemeName,
  }));
}

async function searchFundsForComparison(query) {
  const parts = query.split(/\b(?:vs|versus)\b/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const [leftMatches, rightMatches] = await Promise.all([
    searchMatchingFunds(parts[0], 1),
    searchMatchingFunds(parts[1], 1),
  ]);

  const combined = [...leftMatches, ...rightMatches];
  if (combined.length === 0) return null;
  return combined;
}

function parseFinancialCalculation(text) {
  const lower = text.toLowerCase();
  const isSip = /\bsip\b|monthly|per month|har mahine/.test(lower);
  const isLumpsum = /\blumpsum\b|\blump sum\b|one time|ek saath|ek bar/.test(lower);
  const isGoal =
    !isLumpsum &&
    (/\b(goal|target)\b/.test(lower) ||
      (/\b(crore|cr|lakh|lakhs|lac|banana|banane|chahiye)\b/.test(lower) &&
        /\b(sip|monthly|kitna|need|years?|yrs?|saal)\b/.test(lower)));
  const isComparison = /\b(vs|versus|difference|compare|better)\b/.test(lower);

  if ((!isSip && !isLumpsum && !isGoal) || (isSip && isLumpsum) || isComparison) return null;

  let amount = null;
  const amountRegex = /(?:₹|rs\.?|inr)?\s*(\d+(?:[.,]\d+)?)\s*(k|thousand|lakh|lakhs|lac|lacs|cr|crore|crores)?/gi;
  const numbers = [];
  let m;
  while ((m = amountRegex.exec(lower)) !== null) {
    const raw = parseFloat(m[1].replace(/,/g, ""));
    if (isNaN(raw)) continue;
    const unit = (m[2] || "").toLowerCase();
    let mult = 1;
    if (unit === "k" || unit === "thousand") mult = 1000;
    else if (unit.startsWith("la")) mult = 100000;
    else if (unit.startsWith("cr")) mult = 10000000;
    numbers.push({ value: raw * mult });
  }

  const yearMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?|yr|saal)/);
  const years = yearMatch ? parseFloat(yearMatch[1]) : 10;

  const rateMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:%|percent|pct)/);
  const rate = rateMatch ? parseFloat(rateMatch[1]) : 12;

  for (const n of numbers) {
    if (n.value >= 100) {
      amount = n.value;
      break;
    }
  }

  if (!amount) {
    amount = isGoal ? 10000000 : isSip ? 5000 : 100000;
  }

  const months = Math.round(years * 12);
  const monthlyRate = rate / 12 / 100;

  if (isGoal) {
    const factor = monthlyRate > 0 ? ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate) : months;
    const requiredSip = Math.round(amount / factor);
    const totalInvested = requiredSip * months;
    return {
      type: "GoalSIP",
      targetAmount: amount,
      years,
      rate,
      requiredMonthlySip: requiredSip,
      invested: totalInvested,
      gain: Math.round(amount - totalInvested),
    };
  }

  if (isSip) {
    const totalValue =
      monthlyRate > 0
        ? amount * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate)
        : amount * months;
    const invested = amount * months;
    return {
      type: "SIP",
      amount,
      years,
      rate,
      invested: Math.round(invested),
      gain: Math.round(totalValue - invested),
      totalValue: Math.round(totalValue),
    };
  }

  const totalValue = amount * Math.pow(1 + rate / 100, years);
  return {
    type: "Lumpsum",
    amount,
    years,
    rate,
    invested: Math.round(amount),
    gain: Math.round(totalValue - amount),
    totalValue: Math.round(totalValue),
  };
}

function formatINR(num) {
  return `₹${Number(num).toLocaleString("en-IN")}`;
}

function isMutualFundQuery(text) {
  return /\b(fund|funds|mutual|mf|scheme|schemes|nav|sip|lumpsum|elss|cagr|xirr|amc|etf|index|equity|debt|hybrid|small\s*cap|mid\s*cap|large\s*cap|flexi\s*cap|nifty|sensex|hdfc|sbi|icici|axis|kotak|nippon|parag|parikh|mirae|quant|tata|uti|birla|dsp|motilal|franklin|direct|regular|growth|idcw|dividend|expense\s*ratio|exit\s*load|portfolio|invest|investing|return|returns|analyze|compare)\b/i.test(
    text
  );
}

function buildBuiltInResponse({ message, fundDetailsList, matchedFunds, calcResult }) {
  const lower = message.toLowerCase();
  const lines = [];

  if (calcResult) {
    if (calcResult.type === "GoalSIP") {
      lines.push(`**Goal SIP Plan (${formatINR(calcResult.targetAmount)} in ${calcResult.years} Yrs @ ${calcResult.rate}% p.a.)**`);
      lines.push(`• Required Monthly SIP: **${formatINR(calcResult.requiredMonthlySip)}/month**`);
      lines.push(`• Total You Will Invest: **${formatINR(calcResult.invested)}**`);
      lines.push(`• Estimated Wealth Gain: **${formatINR(calcResult.gain)}**`);
      return lines.join("\n");
    }
    if (calcResult.type === "SIP") {
      lines.push(`**SIP Calculation (${calcResult.years} Years @ ${calcResult.rate}% p.a.)**`);
      lines.push(`• Monthly Investment: **${formatINR(calcResult.amount)}**`);
      lines.push(`• Total Invested: **${formatINR(calcResult.invested)}**`);
      lines.push(`• Estimated Returns: **${formatINR(calcResult.gain)}**`);
      lines.push(`• Projected Corpus: **${formatINR(calcResult.totalValue)}**`);
      return lines.join("\n");
    }
    lines.push(`**Lumpsum Calculation (${calcResult.years} Years @ ${calcResult.rate}% p.a.)**`);
    lines.push(`• One-Time Investment: **${formatINR(calcResult.amount)}**`);
    lines.push(`• Estimated Returns: **${formatINR(calcResult.gain)}**`);
    lines.push(`• Projected Value: **${formatINR(calcResult.totalValue)}**`);
    return lines.join("\n");
  }

  if (fundDetailsList && fundDetailsList.length === 1) {
    const f = fundDetailsList[0];
    lines.push(`**${f.schemeName}**`);
    lines.push(`• Fund House: ${f.fundHouse || "N/A"}`);
    lines.push(`• Category: ${f.schemeCategory || "N/A"} (${f.schemeType || "N/A"})`);
    if (f.latestNav !== null) {
      lines.push(`• Latest NAV: **₹${f.latestNav}** (as of ${f.latestDate})`);
    }
    const r = f.returns;
    const retParts = [];
    if (r["1Y"] !== null) retParts.push(`1Y: **${r["1Y"]}%**`);
    if (r["3Y"] !== null) retParts.push(`3Y CAGR: **${r["3Y"]}%**`);
    if (r["5Y"] !== null) retParts.push(`5Y CAGR: **${r["5Y"]}%**`);
    if (retParts.length > 0) lines.push(`• Trailing Returns: ${retParts.join(" | ")}`);
    lines.push(`\n*Mutual fund investments are subject to market risks.*`);
    return lines.join("\n");
  }

  if (fundDetailsList && fundDetailsList.length > 1) {
    lines.push("**Live Mutual Fund Comparison:**\n");
    lines.push("| Scheme | NAV | 1Y | 3Y CAGR | 5Y CAGR |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const f of fundDetailsList) {
      const nav = f.latestNav !== null ? `₹${f.latestNav}` : "N/A";
      const r1 = f.returns["1Y"] !== null ? `${f.returns["1Y"]}%` : "N/A";
      const r3 = f.returns["3Y"] !== null ? `${f.returns["3Y"]}%` : "N/A";
      const r5 = f.returns["5Y"] !== null ? `${f.returns["5Y"]}%` : "N/A";
      lines.push(`| ${f.schemeName} | ${nav} | ${r1} | ${r3} | ${r5} |`);
    }
    lines.push(`\nClick any fund card below to view full interactive charts.`);
    return lines.join("\n");
  }

  if (/sip\s*(vs|versus|or)\s*lumpsum|lumpsum\s*(vs|versus|or)\s*sip/.test(lower)) {
    return [
      "**SIP vs Lumpsum — Which is better?**",
      "• **SIP**: Best for monthly income — averages market volatility via *Rupee Cost Averaging*.",
      "• **Lumpsum**: Best when deploying a large idle amount or investing in Debt/Liquid funds.",
      "• **Pro Tip**: For equity, park a big lumpsum in a Liquid fund and use **STP** over 6–12 months.",
    ].join("\n");
  }

  if (/direct\s*(vs|or)\s*regular|regular\s*(vs|or)\s*direct/.test(lower)) {
    return [
      "**Direct vs Regular Mutual Fund Plans**",
      "• **Direct Plan**: Zero distributor commission, lower expense ratio, typically **0.5%–1.2% higher annual returns**.",
      "• **Regular Plan**: Bought via distributor/advisor; includes trail commission.",
    ].join("\n");
  }

  if (/\b(hello|hi+|hey+|hy+|hlo|helo|namaste|hola|sup|yo)\b/.test(lower)) {
    return "Hey! 👋 Main aapka **Mutual Fund AI Assistant** hoon. Aap mujhse kisi bhi mutual fund, SIP/Lumpsum calculation, ya koi bhi general sawal pooch sakte hain!";
  }

  if (/\b(best|top|konsa|kaunsa|suggest|recommend|accha|acha)\b/.test(lower)) {
    return [
      "**Best Mutual Fund aapke goal aur time horizon par depend karta hai:**",
      "• **Long Term (5–7+ Years)**: *Flexi-Cap* (e.g. Parag Parikh Flexi Cap) ya *Nifty 50 Index Fund*.",
      "• **High Growth (7+ Years)**: *Mid-Cap* ya *Small-Cap* funds (e.g. HDFC Mid-Cap, SBI Small Cap).",
      "• **Tax Saving (80C)**: *ELSS Funds* (3-year lock-in).",
      "• **Short Term (1–3 Years)**: *Liquid* ya *Short Duration Debt Funds*.",
    ].join("\n");
  }

  if (matchedFunds && matchedFunds.length > 0) {
    lines.push(`I found **${matchedFunds.length}** matching mutual fund scheme(s):`);
    matchedFunds.forEach((f, idx) => {
      lines.push(`${idx + 1}. **${f.schemeName}** (\`${f.schemeCode}\`)`);
    });
    lines.push(`\nClick any fund card below to inspect its live NAV chart and returns.`);
    return lines.join("\n");
  }

  return "Ask me anything — search live mutual funds, compare schemes (e.g. *\"HDFC Mid Cap vs SBI Small Cap\"*), plan a goal SIP (*\"1 crore in 15 years\"*), or ask any general question!";
}

async function callGroq(apiKey, systemPrompt, messages) {
  const models = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
  let lastError = "Unknown error";

  for (const model of models) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.55,
          max_tokens: 1000,
          messages: [
            { role: "system", content: systemPrompt },
            ...messages.map((m) => ({ role: m.role, content: m.content })),
          ],
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const reply = data?.choices?.[0]?.message?.content;
        if (reply) return reply;
        lastError = `Empty response from ${model}`;
      } else {
        const errBody = await res.json().catch(() => null);
        const msg = errBody?.error?.message || res.statusText || "Request failed";
        lastError = `HTTP ${res.status}: ${msg}`;
        console.warn(`Groq model ${model} failed (${res.status}):`, msg);
      }
    } catch (err) {
      lastError = err?.message || "Network error";
      console.warn(`Groq model ${model} fetch error:`, lastError);
    }
  }

  throw new Error(lastError);
}

async function callGemini(apiKey, systemPrompt, messages) {
  const contents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.5, maxOutputTokens: 800 },
      }),
    }
  );

  if (!res.ok) throw new Error(`Gemini API error: ${res.status}`);
  const data = await res.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!reply) throw new Error("Empty Gemini response");
  return reply;
}

async function callOpenAI(apiKey, systemPrompt, messages) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.5,
      max_tokens: 800,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
  });

  if (!res.ok) throw new Error(`OpenAI API error: ${res.status}`);
  const data = await res.json();
  const reply = data?.choices?.[0]?.message?.content;
  if (!reply) throw new Error("Empty OpenAI response");
  return reply;
}

export async function POST(request) {
  try {
    const body = await request.json();
    const messages = Array.isArray(body?.messages) ? body.messages : [];
    const context = body?.context || {};

    const latestUserMsg = [...messages].reverse().find((m) => m.role === "user")?.content?.trim();
    if (!latestUserMsg) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    let currentFundDetails = null;
    if (context?.schemeCode) {
      currentFundDetails = await getFundDetails(context.schemeCode);
    }

    const calcResult = parseFinancialCalculation(latestUserMsg);
    const mfRelevant = isMutualFundQuery(latestUserMsg) || /\b\d{5,7}\b/.test(latestUserMsg);
    const isComparison = /\b(vs|versus|compare)\b/i.test(latestUserMsg);

    let matchedFunds = [];
    let fundDetailsList = [];

    if (!calcResult && mfRelevant) {
      try {
        if (isComparison) {
          const compMatches = await searchFundsForComparison(latestUserMsg);
          if (compMatches) matchedFunds = compMatches;
        }
        if (matchedFunds.length === 0) {
          matchedFunds = await searchMatchingFunds(latestUserMsg, 5);
        }

        // Fetch live NAV & returns for top 3 matched schemes in parallel
        if (matchedFunds.length > 0) {
          const detailPromises = matchedFunds.slice(0, 3).map((f) => getFundDetails(f.schemeCode));
          const resolved = await Promise.all(detailPromises);
          fundDetailsList = resolved.filter(Boolean);
        }
      } catch (err) {
        console.error("Fund search error in /api/chat:", err);
      }
    }

    const isReferringToCurrentFund =
      currentFundDetails &&
      /\b(this fund|iss fund|ye fund|yeh fund|current fund|analyze|returns?|nav|details?)\b/i.test(latestUserMsg) &&
      fundDetailsList.length === 0;

    if (isReferringToCurrentFund && currentFundDetails) {
      fundDetailsList = [currentFundDetails];
    }

    // Merge live NAV/1Y/3Y into matchedFunds for rich UI cards
    const detailsByCode = new Map(fundDetailsList.map((d) => [d.schemeCode, d]));
    const enrichedFunds = matchedFunds.map((f) => {
      const det = detailsByCode.get(f.schemeCode);
      return det
        ? {
            ...f,
            latestNav: det.latestNav,
            returns: det.returns,
          }
        : f;
    });

    const groqKey = getEnvVar("GROQ_API_KEY");
    const geminiKey = getEnvVar("GEMINI_API_KEY");
    const openAiKey = getEnvVar("OPENAI_API_KEY");

    const systemPrompt = [
      "You are the Mutual Fund Explorer AI Assistant — a helpful, accurate, and friendly AI.",
      "You can answer ANY question the user asks (mutual funds, finance, investing, general knowledge, coding, math, casual chat).",
      "Respond naturally in the user's language and tone (English, Hindi, or Hinglish). If they say 'hi', 'hy', or 'hello', greet them warmly and briefly.",
      "Use clean markdown (bullet points, bold numbers, or markdown tables when comparing funds).",
      "When live mutual fund data or calculations are provided below, use those exact figures and never invent NAVs or returns.",
      context?.pathname ? `User is currently on page: ${context.pathname}` : "",
      currentFundDetails ? `Currently viewed fund: ${JSON.stringify(currentFundDetails)}` : "",
      fundDetailsList.length > 0 ? `Live matched fund details: ${JSON.stringify(fundDetailsList)}` : "",
      calcResult ? `Exact financial calculation: ${JSON.stringify(calcResult)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    let reply = null;
    let mode = "smart-engine";
    let groqError = null;

    if (groqKey) {
      try {
        reply = await callGroq(groqKey, systemPrompt, messages.slice(-12));
        mode = "groq";
      } catch (err) {
        groqError = err.message;
        console.warn("Groq fallback triggered:", err.message);
      }
    }

    if (!reply && geminiKey) {
      try {
        reply = await callGemini(geminiKey, systemPrompt, messages.slice(-10));
        mode = "gemini";
      } catch (err) {
        console.warn("Gemini fallback triggered:", err.message);
      }
    }

    if (!reply && openAiKey) {
      try {
        reply = await callOpenAI(openAiKey, systemPrompt, messages.slice(-10));
        mode = "openai";
      } catch (err) {
        console.warn("OpenAI fallback triggered:", err.message);
      }
    }

    if (!reply) {
      reply = buildBuiltInResponse({
        message: latestUserMsg,
        fundDetailsList,
        matchedFunds: enrichedFunds,
        calcResult,
      });
    }

    return NextResponse.json({
      reply,
      mode,
      funds: enrichedFunds,
      calculation: calcResult,
      debug: {
        hasGroqKey: Boolean(groqKey),
        groqError,
      },
    });
  } catch (error) {
    console.error("Error in /api/chat:", error);
    return NextResponse.json(
      { error: "Unable to process chat request", details: error.message },
      { status: 500 }
    );
  }
}
