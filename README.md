# Smart FoodPlan

A web and mobile-friendly production planning, inventory management, grocery receipt OCR, and cost control application designed for small food businesses, home bakeries, and kuih producers.

## Features

- **User Authentication & Business Profile**: Email/password registration and login (`scrypt` password hashing), 6-digit password reset flow, business currency preferences (`RM`, `SGD`, `USD`), and recipe catalog management.
- **Main Dashboard**: Summary of active and completed production plans, estimated vs. actual production costs, predicted demand, raw ingredient stock health, low-stock alerts, recent activities, and cost/valuation charts.
- **AI Production Planner**: Forecasts customer demand and recommends batch quantities based on product, production date, and historical production logs, paired with recipe BOM scaling.
- **Regeneration Engine**: Suggests up to 3 practical alternative batch plans (Zero-Purchase Stock Batch, Safe Buffer Batch, Budget-Fitted Batch, or Lean/Split Batch) when a plan faces insufficient stock, high cost, or budget constraints.
- **Ingredient & Stock Management**: Full raw ingredient CRUD, pack-size and pack-price unit costing, low-stock thresholds, manual restock/usage/wastage adjustments, and stock movement history.
- **Grocery Bill & Receipt Scanner (OCR)**: Upload or capture a receipt photo on desktop or mobile to extract supplier details, dates, RM totals, and itemized ingredient quantities directly into pantry stock.
- **Production & Cost Calculator**: Simulate batch quantities to calculate required raw ingredients, total production cost, cost per unit, break-even volume, projected revenue, and profit margin.
- **Cost Analyzer & Budget Optimization**: Tracks top cost-driving ingredients, compares margins across plans, manages daily/weekly/monthly budget ceilings, and highlights cost-saving opportunities.
- **Production Tracking & Reports**: Record actual produced quantities and wastage, compare forecast vs. actual variance, auto-deduct used ingredients, filter daily/weekly/monthly reports, and export to CSV or print.
- **Rule-Based Feasibility Classification**: Classifies every plan deterministically as `Feasible`, `Moderate`, `High Cost`, `Insufficient Stock`, or `Over Budget`.
- **Mobile PWA Support**: Installable on Android and iOS home screens with mobile bottom thumb-zone navigation and camera receipt capture.

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite, `vite-plugin-pwa`, Lucide Icons
- **Backend**: Node.js, Express
- **Database**: SQLite (`better-sqlite3`)
- **AI Integration**: `@google/genai` (server-side only)

## Prerequisites

- **Node.js** v20 LTS or v22 LTS (recommended)
- A **Gemini API key** (configured in `.env`)

## Local Setup

1. Create a `.env` file in the project root (based on `.env.example`):

   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   APP_URL="http://localhost:3000"
   ```

2. Install dependencies:

   ```bash
   npm install --legacy-peer-deps
   ```

3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open the application in your browser:

   - **Desktop:** `http://localhost:3000`
   - **Mobile (same Wi-Fi):** Use the Network / Mobile URL printed in the terminal (e.g., `http://<your-local-ip>:3000`)

## Available Scripts

- `npm run dev` — Starts the Express + Vite full-stack development server on port `3000`
- `npm run build` — Builds the production frontend bundle into `dist/`
- `npm run start` — Runs the production server (`node server.ts`)
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
