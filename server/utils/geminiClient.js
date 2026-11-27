/**
 * Calls Google Gemini API (free tier: https://aistudio.google.com/apikey)
 * Retries alternate models when the primary is overloaded / rate-limited.
 */

const DEFAULT_MODELS = [
  process.env.GEMINI_MODEL,
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
].filter(Boolean)

// de-dupe while preserving order
const MODEL_CANDIDATES = [...new Set(DEFAULT_MODELS)]

const shouldRetryWithNextModel = (status, message = "") => {
  const text = String(message).toLowerCase()
  return (
    status === 429 ||
    status === 503 ||
    text.includes("high demand") ||
    text.includes("overloaded") ||
    text.includes("unavailable") ||
    text.includes("not found") ||
    text.includes("is not supported")
  )
}

async function callGeminiModel({ apiKey, model, systemPrompt, contents }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 1024,
      },
    }),
  })

  const data = await response.json()
  return { response, data }
}

exports.askGemini = async ({ systemPrompt, userMessage, history = [] }) => {
  const apiKey = process.env.GEMINI_API_KEY

  if (!apiKey) {
    const error = new Error(
      "GEMINI_API_KEY is missing. Add it on Render from https://aistudio.google.com/apikey"
    )
    error.statusCode = 500
    throw error
  }

  const contents = []

  for (const turn of history.slice(-6)) {
    if (!turn?.role || !turn?.content) continue
    contents.push({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: String(turn.content) }],
    })
  }

  contents.push({
    role: "user",
    parts: [{ text: userMessage }],
  })

  let lastError = null

  for (const model of MODEL_CANDIDATES) {
    try {
      const { response, data } = await callGeminiModel({
        apiKey,
        model,
        systemPrompt,
        contents,
      })

      if (!response.ok) {
        const message =
          data?.error?.message || "Failed to get a response from Gemini"
        if (shouldRetryWithNextModel(response.status, message)) {
          lastError = new Error(`${model}: ${message}`)
          lastError.statusCode = response.status
          console.warn(`Gemini model unavailable, trying next: ${model}`)
          continue
        }
        const error = new Error(message)
        error.statusCode = response.status
        throw error
      }

      const reply =
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("") ||
        "I could not generate a response. Please try again."

      return reply.trim()
    } catch (error) {
      if (error.statusCode && !shouldRetryWithNextModel(error.statusCode, error.message)) {
        throw error
      }
      lastError = error
      console.warn(`Gemini request failed for ${model}:`, error.message)
    }
  }

  const error = new Error(
    lastError?.message ||
      "AI tutor is temporarily unavailable. Please try again in a moment."
  )
  error.statusCode = lastError?.statusCode || 503
  throw error
}
