"""One-shot script: gera a logo CredFácil via Gemini Nano Banana."""
import asyncio, base64, os
from dotenv import load_dotenv
from emergentintegrations.llm.chat import LlmChat, UserMessage

load_dotenv("/app/backend/.env")

PROMPT = (
    "Logo design for a Brazilian fintech mobile app named 'CredFácil'. "
    "Modern minimalist flat icon style, suitable for a mobile app icon. "
    "Composition: a clean stylized wallet/money icon (or a check/cheque combined with a coin) "
    "above a clean wordmark text 'CredFácil' in a modern bold sans-serif typeface. "
    "Color palette: emerald green (#10B981) as the only accent color, "
    "soft glow, on a deep dark background (#0a0a0a). "
    "High contrast, premium financial app feeling, similar to Nubank / Stripe / Mercado Pago, "
    "no shadows, no gradients excess, ultra clean vector look. "
    "Square 1:1 composition, centered, generous padding around. "
    "No people, no other text, no extra elements. Output: single high quality logo image."
)

async def main():
    api_key = os.getenv("EMERGENT_LLM_KEY")
    chat = LlmChat(api_key=api_key, session_id="credfacil-logo-gen", system_message="You are a professional brand designer.")
    chat.with_model("gemini", "gemini-3.1-flash-image-preview").with_params(modalities=["image", "text"])
    msg = UserMessage(text=PROMPT)
    text, images = await chat.send_message_multimodal_response(msg)
    print("text:", (text or "")[:120])
    if not images:
        print("NO IMAGES")
        return
    out = "/app/frontend/assets/images/credfacil-logo.png"
    img_bytes = base64.b64decode(images[0]["data"])
    with open(out, "wb") as f:
        f.write(img_bytes)
    print(f"saved: {out} ({len(img_bytes)} bytes)")

asyncio.run(main())
