import axios from "axios";

const API_KEY = import.meta.env.VITE_GROQ_API_KEY;
const API_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "openai/gpt-oss-20b";

export const fetchChatCompletion = async (messages) => {
  if (!API_KEY) {
    throw new Error(
      "Missing VITE_GROQ_API_KEY. Add it to a .env file and restart the dev server."
    );
  }

  try {
    const response = await axios.post(
      API_URL,
      {
        model: MODEL,
        messages,
      },
      {
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${API_KEY}`,
        },
      }
    );
    return response.data.choices[0].message.content;
  } catch (error) {
    console.error("Error fetching chat completion:", error);
    throw error;
  }
};
