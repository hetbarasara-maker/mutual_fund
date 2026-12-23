"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import {
  Box,
  Typography,
  IconButton,
  TextField,
  Chip,
  Paper,
  Tooltip,
  Fade,
  CircularProgress,
  Button,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SendRoundedIcon from "@mui/icons-material/SendRounded";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import OpenInFullIcon from "@mui/icons-material/OpenInFull";
import CloseFullscreenIcon from "@mui/icons-material/CloseFullscreen";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";
import TrendingUpIcon from "@mui/icons-material/TrendingUp";
import PersonOutlineIcon from "@mui/icons-material/PersonOutline";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import CheckIcon from "@mui/icons-material/Check";
import MicIcon from "@mui/icons-material/Mic";
import MicOffIcon from "@mui/icons-material/MicOff";
import { usePathname, useRouter } from "next/navigation";

const STORAGE_KEY = "mf_ai_chat_history";

const INITIAL_MESSAGE = {
  id: "welcome",
  role: "assistant",
  content:
    "Hi! I'm your **Mutual Fund AI Assistant**.\nAsk me anything — search live funds, compare schemes, plan a SIP goal, or ask any general question!",
  funds: [],
};

function renderInlineFormatting(text) {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith("**") && token.endsWith("**") && token.length > 4) {
      return (
        <Box component="strong" key={idx} sx={{ color: "#fff", fontWeight: 700 }}>
          {token.slice(2, -2)}
        </Box>
      );
    }
    if (token.startsWith("`") && token.endsWith("`") && token.length > 2) {
      return (
        <Box
          component="code"
          key={idx}
          sx={{
            px: 0.7,
            py: 0.15,
            borderRadius: 1,
            backgroundColor: "rgba(0, 255, 127, 0.12)",
            color: "#00FF7F",
            fontSize: "0.8em",
            fontFamily: "var(--font-geist-mono), monospace",
          }}
        >
          {token.slice(1, -1)}
        </Box>
      );
    }
    if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      return (
        <Box component="em" key={idx} sx={{ color: "rgba(255,255,255,0.75)" }}>
          {token.slice(1, -1)}
        </Box>
      );
    }
    return <span key={idx}>{token}</span>;
  });
}

function FormattedMessage({ content }) {
  const lines = (content || "").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Detect markdown table
    if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].trim().startsWith("|")) {
      const tableLines = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i].trim());
        i++;
      }

      const parsedRows = tableLines
        .filter((l) => !/^\|[\s\-:|]+\|$/.test(l))
        .map((l) =>
          l
            .split("|")
            .slice(1, -1)
            .map((cell) => cell.trim())
        );

      if (parsedRows.length > 0) {
        const [header, ...bodyRows] = parsedRows;
        blocks.push(
          <Box
            key={`table-${i}`}
            sx={{
              overflowX: "auto",
              my: 0.6,
              borderRadius: "10px",
              border: "1px solid rgba(0, 255, 127, 0.2)",
              backgroundColor: "rgba(0, 0, 0, 0.35)",
            }}
          >
            <Box component="table" sx={{ width: "100%", borderCollapse: "collapse", fontSize: "0.76rem" }}>
              <Box component="thead">
                <Box component="tr" sx={{ backgroundColor: "rgba(0, 255, 127, 0.1)" }}>
                  {header.map((cell, ci) => (
                    <Box
                      component="th"
                      key={ci}
                      sx={{
                        px: 1,
                        py: 0.7,
                        textAlign: "left",
                        color: "#00FF7F",
                        fontWeight: 700,
                        borderBottom: "1px solid rgba(0, 255, 127, 0.2)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {cell}
                    </Box>
                  ))}
                </Box>
              </Box>
              <Box component="tbody">
                {bodyRows.map((row, ri) => (
                  <Box
                    component="tr"
                    key={ri}
                    sx={{
                      "&:not(:last-child) td": {
                        borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
                      },
                    }}
                  >
                    {row.map((cell, ci) => (
                      <Box
                        component="td"
                        key={ci}
                        sx={{
                          px: 1,
                          py: 0.65,
                          color: "rgba(255, 255, 255, 0.88)",
                        }}
                      >
                        {renderInlineFormatting(cell)}
                      </Box>
                    ))}
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        );
      }
      continue;
    }

    if (!line.trim()) {
      blocks.push(<Box key={`sp-${i}`} sx={{ height: 4 }} />);
      i++;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)/);
    if (headingMatch) {
      blocks.push(
        <Typography
          key={`hd-${i}`}
          variant="subtitle2"
          sx={{ fontWeight: 800, color: "#00FF7F", fontSize: "0.9rem", mt: 0.4 }}
        >
          {renderInlineFormatting(headingMatch[2])}
        </Typography>
      );
      i++;
      continue;
    }

    blocks.push(
      <Typography
        key={`ln-${i}`}
        variant="body2"
        sx={{
          fontSize: "0.86rem",
          lineHeight: 1.6,
          color: "rgba(255, 255, 255, 0.9)",
          wordBreak: "break-word",
        }}
      >
        {renderInlineFormatting(line)}
      </Typography>
    );
    i++;
  }

  return <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>{blocks}</Box>;
}

export default function AIChatbot() {
  const pathname = usePathname();
  const router = useRouter();

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState([INITIAL_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [aiMode, setAiMode] = useState("groq");
  const [statusNote, setStatusNote] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);

  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);

  const currentSchemeCode = useMemo(() => {
    const match = pathname?.match(/^\/funds\/(\d+)/);
    return match ? match[1] : null;
  }, [pathname]);

  const quickPrompts = useMemo(() => {
    if (currentSchemeCode) {
      return [
        "Analyze this fund",
        "Calculate ₹5,000 SIP for 10 years",
        "1 crore goal in 15 years",
        "Compare HDFC Mid Cap vs SBI Small Cap",
      ];
    }
    return [
      "HDFC Mid Cap vs SBI Small Cap",
      "1 crore goal in 15 years",
      "Parag Parikh Flexi Cap",
      "SIP vs Lumpsum?",
    ];
  }, [currentSchemeCode]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      setSpeechSupported(Boolean(SR));
    }
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setMessages(parsed);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // Ignore storage errors
    }
  }, [messages]);

  useEffect(() => {
    if (open) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, loading, open]);

  const handleClear = () => {
    setMessages([INITIAL_MESSAGE]);
    setStatusNote(null);
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleCopy = async (id, text) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const toggleVoice = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;

    const recognition = new SR();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
      setListening(false);
    };

    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);

    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const sendMessage = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      funds: [],
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!textOverride) setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages
            .filter((m) => m.id !== "welcome")
            .map((m) => ({ role: m.role, content: m.content })),
          context: {
            pathname,
            schemeCode: currentSchemeCode,
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to get response");
      }

      if (data.mode) {
        setAiMode(data.mode);
      }
      if (data.mode === "smart-engine") {
        if (data.debug && data.debug.hasGroqKey === false) {
          setStatusNote("Groq key missing in .env.local");
        } else if (data.debug?.groqError) {
          setStatusNote(`Groq: ${data.debug.groqError.slice(0, 48)}`);
        } else {
          setStatusNote(null);
        }
      } else {
        setStatusNote(null);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: data.reply || "I couldn't generate a response. Please try again.",
          funds: Array.isArray(data.funds) ? data.funds : [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: "Sorry, I ran into a temporary issue connecting to the assistant. Please try again.",
          funds: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const modeLabel =
    statusNote ||
    (aiMode === "groq"
      ? "Groq AI • Live MF Data"
      : aiMode === "gemini"
      ? "Gemini AI • Live MF Data"
      : aiMode === "openai"
      ? "OpenAI • Live MF Data"
      : "Live MF Data Engine");

  return (
    <>
      {/* Floating Chat Window */}
      <Fade in={open} unmountOnExit>
        <Paper
          elevation={24}
          sx={{
            position: "fixed",
            bottom: { xs: 80, sm: 90 },
            right: { xs: 12, sm: 24 },
            left: { xs: 12, sm: "auto" },
            width: {
              xs: "calc(100vw - 24px)",
              sm: expanded ? 560 : 415,
            },
            height: {
              xs: "75vh",
              sm: expanded ? 650 : 560,
            },
            maxHeight: "calc(100vh - 115px)",
            zIndex: 1400,
            display: "flex",
            flexDirection: "column",
            borderRadius: "24px",
            overflow: "hidden",
            backgroundColor: "rgba(8, 8, 8, 0.94)",
            backdropFilter: "blur(24px)",
            border: "1px solid rgba(0, 255, 127, 0.28)",
            boxShadow:
              "0 20px 60px rgba(0, 0, 0, 0.85), 0 0 28px rgba(0, 255, 127, 0.12)",
          }}
        >
          {/* Header */}
          <Box
            sx={{
              px: 2.2,
              py: 1.5,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "rgba(5, 5, 5, 0.85)",
              borderBottom: "1px solid rgba(0, 255, 127, 0.15)",
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.3 }}>
              <Box
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: "12px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "rgba(0, 255, 127, 0.12)",
                  border: "1px solid rgba(0, 255, 127, 0.45)",
                  color: "#00FF7F",
                  boxShadow: "0 0 12px rgba(0, 255, 127, 0.25)",
                }}
              >
                <AutoAwesomeIcon sx={{ fontSize: 19 }} />
              </Box>
              <Box>
                <Typography
                  variant="subtitle2"
                  sx={{
                    fontWeight: 800,
                    color: "#00FF7F",
                    lineHeight: 1.2,
                    letterSpacing: 0.4,
                    textShadow: "0 0 10px rgba(0, 255, 127, 0.35)",
                  }}
                >
                  AI Assistant
                </Typography>
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.6, mt: 0.2 }}>
                  <Box
                    sx={{
                      width: 7,
                      height: 7,
                      borderRadius: "50%",
                      backgroundColor: "#00FF7F",
                      boxShadow: "0 0 8px #00FF7F",
                    }}
                  />
                  <Typography variant="caption" sx={{ color: "rgba(255, 255, 255, 0.72)", fontSize: "0.71rem", fontWeight: 600 }}>
                    {modeLabel}
                  </Typography>
                </Box>
              </Box>
            </Box>

            <Box sx={{ display: "flex", alignItems: "center", gap: 0.4 }}>
              <Tooltip title="Clear chat">
                <IconButton
                  size="small"
                  onClick={handleClear}
                  sx={{
                    color: "rgba(255,255,255,0.65)",
                    borderRadius: "10px",
                    "&:hover": { color: "#00FF7F", backgroundColor: "rgba(0, 255, 127, 0.1)" },
                  }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              <Tooltip title={expanded ? "Compact" : "Expand"}>
                <IconButton
                  size="small"
                  onClick={() => setExpanded((prev) => !prev)}
                  sx={{
                    display: { xs: "none", sm: "inline-flex" },
                    color: "rgba(255,255,255,0.65)",
                    borderRadius: "10px",
                    "&:hover": { color: "#00FF7F", backgroundColor: "rgba(0, 255, 127, 0.1)" },
                  }}
                >
                  {expanded ? <CloseFullscreenIcon fontSize="small" /> : <OpenInFullIcon fontSize="small" />}
                </IconButton>
              </Tooltip>
              <Tooltip title="Close">
                <IconButton
                  size="small"
                  onClick={() => setOpen(false)}
                  sx={{
                    color: "rgba(255,255,255,0.7)",
                    borderRadius: "10px",
                    "&:hover": { color: "#ff6b6b", backgroundColor: "rgba(255, 107, 107, 0.1)" },
                  }}
                >
                  <CloseIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Box>
          </Box>

          {/* Messages List */}
          <Box
            sx={{
              flex: 1,
              overflowY: "auto",
              p: 2,
              display: "flex",
              flexDirection: "column",
              gap: 1.6,
            }}
          >
            {messages.map((msg) => {
              const isUser = msg.role === "user";
              return (
                <Box
                  key={msg.id}
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: isUser ? "flex-end" : "flex-start",
                    gap: 0.7,
                  }}
                >
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "flex-end",
                      flexDirection: isUser ? "row-reverse" : "row",
                      gap: 0.9,
                      maxWidth: "93%",
                    }}
                  >
                    <Box
                      sx={{
                        width: 26,
                        height: 26,
                        borderRadius: "8px",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: isUser
                          ? "rgba(255, 255, 255, 0.06)"
                          : "rgba(0, 255, 127, 0.12)",
                        border: isUser
                          ? "1px solid rgba(255, 255, 255, 0.14)"
                          : "1px solid rgba(0, 255, 127, 0.35)",
                        color: isUser ? "#fff" : "#00FF7F",
                      }}
                    >
                      {isUser ? (
                        <PersonOutlineIcon sx={{ fontSize: 15 }} />
                      ) : (
                        <AutoAwesomeIcon sx={{ fontSize: 14 }} />
                      )}
                    </Box>

                    <Box
                      sx={{
                        position: "relative",
                        px: 1.8,
                        py: 1.25,
                        borderRadius: isUser ? "18px 18px 4px 18px" : "18px 18px 18px 4px",
                        backgroundColor: isUser
                          ? "rgba(0, 255, 127, 0.12)"
                          : "rgba(255, 255, 255, 0.04)",
                        border: isUser
                          ? "1px solid rgba(0, 255, 127, 0.35)"
                          : "1px solid rgba(255, 255, 255, 0.08)",
                      }}
                    >
                      {isUser ? (
                        <Typography variant="body2" sx={{ fontSize: "0.88rem", color: "#fff", fontWeight: 500 }}>
                          {msg.content}
                        </Typography>
                      ) : (
                        <>
                          <FormattedMessage content={msg.content} />
                          <Box sx={{ display: "flex", justifyContent: "flex-end", mt: 0.4 }}>
                            <Tooltip title={copiedId === msg.id ? "Copied!" : "Copy"}>
                              <IconButton
                                size="small"
                                onClick={() => handleCopy(msg.id, msg.content)}
                                sx={{
                                  p: 0.35,
                                  color: copiedId === msg.id ? "#00FF7F" : "rgba(255,255,255,0.35)",
                                  "&:hover": { color: "#00FF7F" },
                                }}
                              >
                                {copiedId === msg.id ? (
                                  <CheckIcon sx={{ fontSize: 13 }} />
                                ) : (
                                  <ContentCopyIcon sx={{ fontSize: 13 }} />
                                )}
                              </IconButton>
                            </Tooltip>
                          </Box>
                        </>
                      )}
                    </Box>
                  </Box>

                  {/* Rich Clickable Fund Cards */}
                  {!isUser && Array.isArray(msg.funds) && msg.funds.length > 0 && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.65, width: "86%", ml: 4.3 }}>
                      {msg.funds.slice(0, 4).map((fund) => (
                        <Button
                          key={fund.schemeCode}
                          onClick={() => {
                            router.push(`/funds/${fund.schemeCode}`);
                            if (window.innerWidth < 600) setOpen(false);
                          }}
                          sx={{
                            justifyContent: "space-between",
                            textAlign: "left",
                            textTransform: "none",
                            px: 1.4,
                            py: 0.9,
                            borderRadius: "12px",
                            backgroundColor: "rgba(0, 255, 127, 0.06)",
                            border: "1px solid rgba(0, 255, 127, 0.24)",
                            color: "#fff",
                            transition: "all 0.2s ease",
                            "&:hover": {
                              backgroundColor: "rgba(0, 255, 127, 0.16)",
                              borderColor: "#00FF7F",
                              transform: "translateX(3px)",
                            },
                          }}
                        >
                          <Box sx={{ display: "flex", alignItems: "center", gap: 1, overflow: "hidden", flex: 1 }}>
                            <TrendingUpIcon sx={{ color: "#00FF7F", fontSize: 16, flexShrink: 0 }} />
                            <Box sx={{ overflow: "hidden" }}>
                              <Typography
                                sx={{
                                  fontSize: "0.78rem",
                                  fontWeight: 700,
                                  color: "#fff",
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {fund.schemeName}
                              </Typography>
                              <Typography sx={{ fontSize: "0.68rem", color: "rgba(255,255,255,0.55)" }}>
                                Code: {fund.schemeCode}
                                {fund.latestNav ? ` • NAV ₹${fund.latestNav}` : ""}
                                {fund.returns?.["1Y"] !== null && fund.returns?.["1Y"] !== undefined
                                  ? ` • 1Y: ${fund.returns["1Y"]}%`
                                  : ""}
                              </Typography>
                            </Box>
                          </Box>
                        </Button>
                      ))}
                    </Box>
                  )}
                </Box>
              );
            })}

            {loading && (
              <Box
                sx={{
                  alignSelf: "flex-start",
                  ml: 4.3,
                  px: 1.8,
                  py: 1.1,
                  borderRadius: "18px 18px 18px 4px",
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  border: "1px solid rgba(0, 255, 127, 0.2)",
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                }}
              >
                <CircularProgress size={14} sx={{ color: "#00FF7F" }} />
                <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.72)", fontWeight: 500 }}>
                  Thinking...
                </Typography>
              </Box>
            )}

            <div ref={messagesEndRef} />
          </Box>

          {/* Quick Prompt Chips */}
          <Box
            sx={{
              px: 1.6,
              pb: 1.1,
              display: "flex",
              gap: 0.8,
              overflowX: "auto",
              "&::-webkit-scrollbar": { display: "none" },
            }}
          >
            {quickPrompts.map((prompt) => (
              <Chip
                key={prompt}
                label={prompt}
                size="small"
                onClick={() => sendMessage(prompt)}
                disabled={loading}
                sx={{
                  flexShrink: 0,
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(0, 255, 127, 0.25)",
                  color: "rgba(255, 255, 255, 0.85)",
                  fontSize: "0.74rem",
                  fontWeight: 500,
                  transition: "all 0.2s ease",
                  "&:hover": {
                    backgroundColor: "rgba(0, 255, 127, 0.16)",
                    borderColor: "#00FF7F",
                    color: "#00FF7F",
                  },
                }}
              />
            ))}
          </Box>

          {/* Input Bar */}
          <Box
            sx={{
              p: 1.4,
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              backgroundColor: "rgba(0, 0, 0, 0.55)",
              display: "flex",
              alignItems: "center",
              gap: 0.8,
            }}
          >
            <TextField
              fullWidth
              size="small"
              multiline
              maxRows={3}
              placeholder={listening ? "Listening..." : "Ask anything — funds, SIP, finance..."}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={loading}
              sx={{
                "& .MuiOutlinedInput-root": {
                  color: "#fff",
                  fontSize: "0.88rem",
                  borderRadius: "14px",
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  "& fieldset": { borderColor: "rgba(255, 255, 255, 0.12)" },
                  "&:hover fieldset": { borderColor: "rgba(0, 255, 127, 0.45)" },
                  "&.Mui-focused fieldset": { borderColor: "#00FF7F" },
                },
                "& .MuiInputBase-input::placeholder": {
                  color: "rgba(255, 255, 255, 0.42)",
                },
              }}
            />
            {speechSupported && (
              <Tooltip title={listening ? "Stop voice input" : "Speak"}>
                <IconButton
                  onClick={toggleVoice}
                  disabled={loading}
                  sx={{
                    width: 40,
                    height: 40,
                    borderRadius: "12px",
                    backgroundColor: listening ? "rgba(255, 92, 92, 0.18)" : "rgba(255, 255, 255, 0.05)",
                    border: listening ? "1px solid #ff5c5c" : "1px solid rgba(255, 255, 255, 0.12)",
                    color: listening ? "#ff5c5c" : "rgba(255, 255, 255, 0.7)",
                    "&:hover": {
                      borderColor: "#00FF7F",
                      color: "#00FF7F",
                    },
                  }}
                >
                  {listening ? <MicOffIcon fontSize="small" /> : <MicIcon fontSize="small" />}
                </IconButton>
              </Tooltip>
            )}
            <IconButton
              onClick={() => sendMessage()}
              disabled={!input.trim() || loading}
              sx={{
                width: 42,
                height: 42,
                borderRadius: "12px",
                backgroundColor: "rgba(0, 255, 127, 0.15)",
                border: "1px solid rgba(0, 255, 127, 0.5)",
                color: "#00FF7F",
                transition: "all 0.2s ease",
                "&:hover": {
                  backgroundColor: "#00FF7F",
                  color: "#000",
                  boxShadow: "0 4px 15px rgba(0, 255, 127, 0.4)",
                },
                "&.Mui-disabled": {
                  backgroundColor: "rgba(255, 255, 255, 0.05)",
                  borderColor: "rgba(255, 255, 255, 0.1)",
                  color: "rgba(255, 255, 255, 0.25)",
                },
              }}
            >
              <SendRoundedIcon fontSize="small" />
            </IconButton>
          </Box>
        </Paper>
      </Fade>

      {/* Website-matched Dark Glass + #00FF7F Floating Toggle Button */}
      <Tooltip title={open ? "Close AI Assistant" : "Ask AI Assistant"} placement="left">
        <Button
          onClick={() => setOpen((prev) => !prev)}
          aria-label="Toggle AI Chatbot"
          sx={{
            position: "fixed",
            bottom: { xs: 16, sm: 24 },
            right: { xs: 16, sm: 24 },
            zIndex: 1400,
            minWidth: { xs: 54, sm: open ? 54 : "auto" },
            height: 54,
            px: { xs: 0, sm: open ? 0 : 2.4 },
            borderRadius: "16px",
            textTransform: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 1,
            backgroundColor: "rgba(10, 10, 10, 0.85)",
            backdropFilter: "blur(20px)",
            color: "#00FF7F",
            border: "1px solid rgba(0, 255, 127, 0.45)",
            boxShadow: "0 8px 28px rgba(0, 0, 0, 0.7), 0 0 18px rgba(0, 255, 127, 0.22)",
            transition: "all 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
            "&:hover": {
              backgroundColor: "rgba(0, 255, 127, 0.15)",
              borderColor: "#00FF7F",
              transform: "translateY(-2px)",
              boxShadow: "0 8px 25px rgba(0, 255, 127, 0.4)",
            },
          }}
        >
          {open ? (
            <CloseIcon sx={{ fontSize: 24, color: "#00FF7F" }} />
          ) : (
            <>
              <AutoAwesomeIcon
                sx={{
                  fontSize: 20,
                  color: "#00FF7F",
                  filter: "drop-shadow(0 0 6px rgba(0, 255, 127, 0.6))",
                }}
              />
              <Typography
                sx={{
                  display: { xs: "none", sm: "block" },
                  fontWeight: 700,
                  fontSize: "0.92rem",
                  letterSpacing: 0.4,
                  color: "#00FF7F",
                  textShadow: "0 0 10px rgba(0, 255, 127, 0.4)",
                }}
              >
                AI Chat
              </Typography>
            </>
          )}
        </Button>
      </Tooltip>
    </>
  );
}
