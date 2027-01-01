// Photo calorie estimates through Firebase AI Logic. The Gemini key never reaches the browser.
import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js";
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-ai.js";
import { appCheckKey } from "./firebase-config.js";
import { auth } from "./sync.js";

const MODEL = "gemini-3.1-flash-lite";
let model;
let appCheckInitialized = false;

function initAI() {
  if (model || !appCheckKey || !getApps().length) return model;
  const app = getApp();
  if (!appCheckInitialized) {
    try {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(appCheckKey),
        isTokenAutoRefreshEnabled: true
      });
    } catch (err) {
      // Safe if another module already initialized App Check on this app.
      if (!/already exists|already initialized/i.test(String(err?.message || err))) throw err;
    }
    appCheckInitialized = true;
  }
  const number = Schema.number();
  model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), {
    model: MODEL,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: Schema.object({
        properties: {
          food: Schema.boolean(),
          calories: number,
          protein: number,
          carbs: number,
          fat: number
        }
      })
    }
  });
  return model;
}

// Initialize on demand so setup errors can be shown in the scanner.

const toFiniteNumber = v => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);

window.photoEstimate = {
  ready: () => {
    const activeModel = initAI();
    if (!activeModel) return "Photo estimates are not set up yet.";
    if (!auth?.currentUser) return "Sign in to use photo estimates.";
    return "";
  },
  async run(file, grams) {
    const activeModel = initAI();
    if (!activeModel) throw new Error("Photo estimates are not configured.");
    let data;
    if(typeof file==='string' && file.startsWith('data:image/jpeg;base64,')){
      data=file.split(',')[1];
    } else {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas unavailable.");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        data = dataUrl.split(",")[1];
        if (!data) throw new Error("Could not encode image.");
      } finally {
        bitmap.close?.();
      }
    }
    const result = await activeModel.generateContent([
      "Estimate total calories and grams of protein, carbs and fat for the food in this photo. Return all four numbers. Set food to false and all numbers to zero if there is no food." +
      (Number.isFinite(grams) && grams > 0 ? ` The entire edible portion pictured weighs ${grams} grams excluding the plate. Use that total mass, divide it among the visible foods, and return totals for the full portion.` : ""),
      { inlineData: { data, mimeType: "image/jpeg" } }
    ]);

    const rawText = typeof result?.response?.text === "function" ? result.response.text() : "";
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error("Invalid estimate response.");
    }

    const food = Boolean(parsed?.food);
    if (!food) return { food: false, calories: 0, protein: 0, carbs: 0, fat: 0 };

    if (!["calories","protein","carbs","fat"].every(k => Number.isFinite(parsed[k]) && parsed[k] >= 0)) throw new Error("incomplete");
    return {
      food: true,
      calories: toFiniteNumber(parsed?.calories),
      protein: toFiniteNumber(parsed?.protein),
      carbs: toFiniteNumber(parsed?.carbs),
      fat: toFiniteNumber(parsed?.fat)
    };
  }
};
