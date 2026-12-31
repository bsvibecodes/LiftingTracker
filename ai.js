// Photo calorie estimates through Firebase AI Logic. The Gemini key never reaches the browser.
import { getApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app-check.js";
import { getAI, getGenerativeModel, GoogleAIBackend, Schema } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-ai.js";
import { appCheckKey } from "./firebase-config.js";
import { auth } from "./sync.js";

const MODEL = "gemini-3.1-flash-lite";
let model;
if (appCheckKey) {
  initializeAppCheck(getApp(), { provider: new ReCaptchaEnterpriseProvider(appCheckKey), isTokenAutoRefreshEnabled: true });
  const number = Schema.number();
  model = getGenerativeModel(getAI(getApp(), { backend: new GoogleAIBackend() }), {
    model: MODEL,
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: Schema.object({ properties: { food: Schema.boolean(), calories: number, protein: number, carbs: number, fat: number } })
    }
  });
}

window.photoEstimate = {
  ready: () => !model ? "Photo estimates are not set up yet." : !auth.currentUser ? "Sign in to use photo estimates." : "",
  async run(file) {
    const bitmap = await createImageBitmap(file), scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
    const result = await model.generateContent([
      "Estimate total calories and grams of protein, carbs and fat for the food in this photo. Set food to false if there is no food.",
      { inlineData: { data, mimeType: "image/jpeg" } }
    ]);
    return JSON.parse(result.response.text());
  }
};
