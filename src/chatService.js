import axios from "axios";

const API_KEY = import.meta.env.VITE_GROQ_API_KEY;
const API_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-20b";

async function postChat(messages, extras = {}) {
  if (!API_KEY) {
    throw new Error(
      "Missing VITE_GROQ_API_KEY. Add it to a .env file and restart the dev server."
    );
  }

  const response = await axios.post(
    API_URL,
    {
      model: MODEL,
      messages,
      ...extras,
    },
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
    }
  );
  return response.data.choices[0].message.content;
}

export const fetchChatCompletion = async (messages) => {
  try {
    return await postChat(messages);
  } catch (error) {
    console.error("Error fetching chat completion:", error);
    throw error;
  }
};

function fallbackTitle(firstMessage) {
  const cleaned = firstMessage.replace(/\s+/g, " ").trim();
  if (!cleaned) return "New chat";
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export const generateChatTitle = async (firstMessage) => {
  try {
    const raw = await postChat(
      [
        {
          role: "system",
          content:
            "Create a short chat title for this user message. 3-6 words, title case, no quotes or punctuation at the ends. Reply with the title only.",
        },
        { role: "user", content: firstMessage },
      ],
      { max_tokens: 256, temperature: 0.3 }
    );

    const title = (raw || "")
      .split("\n")[0]
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/[.?!]+$/g, "")
      .trim()
      .slice(0, 48);

    return title || fallbackTitle(firstMessage);
  } catch (error) {
    console.error("Error generating chat title:", error);
    return fallbackTitle(firstMessage);
  }
};
