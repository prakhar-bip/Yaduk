# Yaduk — AI-Powered Project Discovery & Architecture Blueprint Engine

> **Yaduk** *(noun, Sanskrit / Indic root)*: Focused strategic guidance and purposeful execution.  
> Yaduk serves as an intelligent architect and mentor for engineering students, transforming raw curiosity, technical skills, and constraints into verified, production-grade final-year and flagship capstone projects.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](https://opensource.org/licenses/MIT)
[![Frontend](https://img.shields.io/badge/Frontend-React%2019%20%7C%20TanStack-61DAFB?style=for-the-badge&logo=react)](https://tanstack.com)
[![Backend](https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com)
[![Tests](https://img.shields.io/badge/Tests-Pytest%20%7C%20httpx-4B8BBE?style=for-the-badge&logo=pytest)](backend/tests/)

---

## 🚀 Deployment Architecture (Vercel & Render)

Yaduk is structured as a clean two-service monorepo that deploys on free-tier hosting with **Vercel** and **Render**:

| Component | Deployment Target | Configuration |
| :--- | :--- | :--- |
| **Frontend Web App** | **Vercel** (TanStack Start + Nitro) or **Render** (Node Web Service) | `frontend/vercel.json`, `frontend/vite.config.ts`, `render.yaml` |
| **Backend API** | **Render** (Python FastAPI Web Service) | `render.yaml`, `backend/Dockerfile` |
| **Database** | **PostgreSQL** (Render Managed Postgres, Neon, or Supabase) | `backend/alembic/`, `backend/app/db/database.py` |
| **AI & Agent Engine** | **NVIDIA NIM**: Mistral Large 4 (`mistralai/mistral-large-4-1t-a52b`) for doc generation & chatbot; Nemotron (`nvidia/nemotron-3.5-super-vl-120b-a12b`) for complex reasoning & code generation (optional Groq fallback) | `backend/app/services/ai_service.py` |
| **Rate Limiting** | `slowapi` (in-memory per-endpoint throttling) | `backend/app/main.py` |

---

## 🌟 11-Step Project Intelligence Workflow

1. **Student Discovery**: Interactive questionnaire capturing engineering branch, programming languages, frameworks, domain interests, time budget, and career goals.
2. **Dynamic Student Profile**: Generates an actionable, multi-faceted profile highlighting technical strengths, gaps, and feasibility boundaries.
3. **Personalized Idea Generation**: Produces 3–4 tailored project ideas with concrete problem statements, innovation angles, target users, and difficulty tiers.
4. **Multi-Dimensional Compatibility Scoring**: Real-time evaluation across Skill Match, Interest Alignment, Feasibility, Career Value, and Time Constraints.
5. **Interactive Idea Refinement**: Students can provide natural feedback (*"make it more scalable"*, *"add IoT layer"*, *"switch to Go"*) to dynamically regenerate ideas.
6. **Feasibility Reality Check**: Analyzes student timeline and knowledge gaps, offering an honest verdict, identified risks, and tailored learning paths.
7. **Direction Lock-in**: Selects the winning project direction for deep system architecture generation.
8. **Senior AI Systems Architect**: Context-aware AI architect designs a comprehensive production blueprint.
9. **Comprehensive 8-Phase Engineering Blueprint**:
   - Executive Problem Statement & Core Objectives
   - Minimum Viable Product (MVP) vs Future Scope
   - Complete Justified Tech Stack Breakdown
   - System Architecture, Data Flow & Component Schema
   - 8-Phase Step-by-Step Implementation Roadmap
   - Edge Cases, Technical Pitfalls & Mitigation Strategies
10. **Interactive Yaduk AI Mentor**: Context-injected real-time chat mentor answering doubts, viva exam prep, and implementation hurdles.
11. **Backend Contract, Setup Inspector & Two-Engine Codegen**: Contract-grounded backend/frontend code generation with 1-click `.zip` download.

---

## 🏁 Local Quick Start

### 1. Prerequisites
- Python 3.12+
- Node.js 20.19+ (or Node 22+) and npm
- PostgreSQL (local, Neon, or Supabase)

### 2. Backend Setup
```bash
cd backend

python -m venv venv
.\venv\Scripts\activate   # Windows (or source venv/bin/activate on macOS/Linux)

pip install -r requirements.txt

cp .env.example .env
# Edit .env with your DATABASE_URL, JWT_SECRET_KEY, GROQ_API_KEY, NVIDIA_API_KEY

alembic upgrade head
uvicorn app.main:app --reload --port 8000
```
API docs: `http://localhost:8000/docs`

### 3. Frontend Setup
```bash
cd frontend
npm install

cp .env.example .env
# Set BACKEND_URL=http://127.0.0.1:8000

npm run dev
```
Open `http://localhost:8080` (or the port printed by Vite).

### 4. Running Backend Tests
```bash
cd backend
pytest tests/ -v --tb=short
```

---

## ☁️ Deploying to Vercel & Render

### Option A: Frontend on Vercel + Backend & DB on Render (Recommended)
1. **Deploy Backend + PostgreSQL on Render**:
   - Create a PostgreSQL database on Render (or free external Postgres on [Neon](https://neon.tech) / [Supabase](https://supabase.com) — note that Render Free Postgres expires after 30 days).
   - Create a Render **Web Service** pointing to this repo with:
     - **Root Directory**: `backend`
     - **Runtime**: Python 3
     - **Build Command**: `pip install -r requirements.txt`
     - **Start Command**: `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
     - **Health Check Path**: `/health`
   - Set backend environment variables from `backend/.env.example`.
2. **Deploy Frontend on Vercel**:
   - Import this repo in Vercel and set **Root Directory** to `frontend`.
   - Vercel reads `frontend/vercel.json` (`framework: "tanstack-start"`) and `frontend/vite.config.ts` automatically selects Nitro's `vercel` preset.
   - Add `BACKEND_URL` pointing to your Render backend URL (and optionally `GROQ_API_KEY` / `NVIDIA_API_KEY` for direct chat fallback).
   - Copy your Vercel production URL into `FRONTEND_URL` on the Render backend so CORS allows it (`*.vercel.app` is also allowed by default via `ALLOWED_ORIGIN_REGEX`).

### Option B: Full Stack on Render (One-Click Blueprint)
1. Push this repo to GitHub.
2. In Render Dashboard, click **New → Blueprint** and select this repository.
3. Render reads [`render.yaml`](render.yaml) to provision:
   - `yaduk-db` (PostgreSQL)
   - `yaduk-backend` (FastAPI Python Web Service)
   - `yaduk-frontend` (TanStack Start SSR Node Web Service)
4. Enter the prompted API keys (`GROQ_API_KEY`, `NVIDIA_API_KEY`) when creating the Blueprint.

---

## 🏛️ About Yaduk
**Yaduk** is an independent, developer-first systems engineering platform dedicated to democratizing access to senior-level software architecture, feasibility validation, and interactive mentorship for engineering students and creators worldwide.
