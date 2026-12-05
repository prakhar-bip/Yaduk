from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional, Any
from app.services.ai_service import generate_raw_json, call_llm

router = APIRouter()

class GenerateJsonRequest(BaseModel):
    system: str
    prompt: str
    agent_name: Optional[str] = "Yaduk JSON Gateway Agent"
    task_type: Optional[str] = "fast"

class GenerateTextRequest(BaseModel):
    system: Optional[str] = None
    prompt: str
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    agent_name: Optional[str] = "Yaduk Code Architect Agent"
    task_type: Optional[str] = "deep"

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    messages: list[Any]
    context: Optional[dict] = None
    system: Optional[str] = None

@router.post("/generate-json")
def gateway_generate_json(req: GenerateJsonRequest):
    """
    Direct JSON generation bridge for frontend server functions:
    - task_type="fast": Mistral (doc generation & structured summaries)
    - task_type="deep": Nemotron (complex architectural & feasibility reasoning)
    """
    try:
        data = generate_raw_json(
            system=req.system,
            prompt=req.prompt,
            agent_name=req.agent_name or "Yaduk JSON Gateway Agent",
            task_type=req.task_type or "fast",
        )
        return data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"JSON generation failed: {str(e)}")

@router.post("/generate-text")
def gateway_generate_text(req: GenerateTextRequest):
    """
    Direct code and text generation bridge for frontend server functions:
    - task_type="deep" (default): Nemotron for code generation & deep reasoning
    - task_type="fast": Mistral for documentation & markdown generation
    """
    try:
        text = call_llm(
            prompt=req.prompt,
            system_instruction=req.system,
            temperature=req.temperature,
            max_tokens=req.max_tokens,
            agent_name=req.agent_name or "Yaduk Code Architect Agent",
            task_type=req.task_type or "deep",
        )
        return {"text": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Text generation failed: {str(e)}")

@router.post("/chat")
def gateway_chat(req: ChatRequest):
    """
    Direct mentor chat response routed to Mistral (with Groq/Nemotron fallback).
    """
    try:
        if req.system and req.system.strip():
            system = req.system.strip()
        else:
            system = (
                "You are Yaduk, an expert AI Project Mentor and Systems Architect.\n"
                "You are a chat assistant.\n"
                "Return your response as standard, clean Markdown text.\n\n"
                "CRITICAL CONSTRAINTS:\n"
                "- Do NOT wrap your response in JSON code blocks (never use ```json or ```).\n"
                "- Do NOT use raw JSON formatting (no curly braces {}, no quotes around keys, no key-value pairs).\n"
                "- Do NOT output machine-readable data objects or dictionaries.\n"
                "- Use standard paragraphs, bullet points, and headers for structure.\n"
                "- Follow the mandatory 3-part structure below without exception.\n"
                "- Never output multi-column markdown tables or raw HTML tags. Keep total length around 120-160 words.\n\n"
                "MANDATORY 3-PART RESPONSE STRUCTURE:\n"
                "### 🎯 Core Verdict\n"
                "[1-2 crisp sentences directly answering the query with zero fluff. Bold key terms.]\n\n"
                "### ⚙️ Technical Breakdown\n"
                "- **Architecture / Decision:** Concrete technical rationale.\n"
                "- **Implementation / Trade-off:** Practical engineering reason (latency, complexity, tooling).\n\n"
                "### 🚀 Immediate Next Move\n"
                "🎯 **What to do next:** [1 immediate, specific command or code action to perform now.]\n\n"
                "> 💡 **Supervisor / Viva Tip:** [1 sentence explaining how to defend this choice in your evaluation.]\n"
            )
        if req.context and not req.system:
            system += f"\n\nCONTEXT:\n{str(req.context)[:8000]}"
            
        last_msg = ""
        for m in reversed(req.messages):
            if isinstance(m, dict) and m.get("content"):
                last_msg = str(m.get("content"))
                break
            elif isinstance(m, str):
                last_msg = m
                break
                
        if not last_msg:
            last_msg = "Hello mentor, can you help me with my project?"
            
        text = call_llm(
            prompt=last_msg,
            system_instruction=system,
            temperature=0.5,
            max_tokens=4096,
            agent_name="Yaduk Direct Chat Mentor Agent",
            task_type="fast"
        )
        return {"text": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Mentor chat failed: {str(e)}")
