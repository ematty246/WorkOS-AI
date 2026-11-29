<div align="center">

<img src="frontend/public/workos-logo.png" alt="WorkOS AI logo" width="120" />

# WorkOS AI

### Voice-First Business Coordination for India's Small Service Businesses

A functional hackathon prototype built for the **Wispr Flow Build for Bharat Hackathon**
(Theme: *Livelihoods and Small Businesses*), demonstrated with an AC servicing and maintenance business.

**[Live demo](https://workos-ai-fawn.vercel.app)** ·
**[GitHub repository](https://github.com/ematty246/WorkOS-AI)** ·
**[Quick start for judges](#quick-start-for-judges)** ·
**[Demo credentials](#judge-demo-credentials)** ·
**[End-to-end workflow](#complete-owner-to-customer-business-workflow)** ·
**[Voice AI evaluation](#voice-first-ai-evaluation)**

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Auth_%2B_PostgreSQL-3FCF8E?logo=supabase&logoColor=white)
![Puter.js](https://img.shields.io/badge/AI-Puter.js-1F2937)
![Wispr Flow](https://img.shields.io/badge/Voice-Wispr_Flow-6D28D9)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Deployed_on-Vercel-000000?logo=vercel&logoColor=white)

</div>

> **Status:** WorkOS AI is a working hackathon prototype. It is deployed and usable end to end, but it is not a production-ready commercial system. See [Testing and verification](#testing-and-verification) and [Future roadmap](#future-roadmap) for what has and has not been verified.

---

## Table of contents

1. [Project overview](#project-overview)
2. [Problem statement](#problem-statement)
3. [Proposed solution](#proposed-solution)
4. [Quick start for judges](#quick-start-for-judges)
5. [Judge demo credentials](#judge-demo-credentials)
6. [System architecture](#system-architecture)
7. [User roles and capabilities](#user-roles-and-capabilities)
8. [Initial business setup](#initial-business-setup)
9. [Complete owner-to-customer business workflow](#complete-owner-to-customer-business-workflow)
10. [Voice-first AI evaluation](#voice-first-ai-evaluation)
11. [Human-in-the-loop and responsible AI](#human-in-the-loop-and-responsible-ai)
12. [Multilingual assistance](#multilingual-assistance)
13. [Data synchronization](#data-synchronization)
14. [Technology stack](#technology-stack)
15. [Repository structure](#repository-structure)
16. [Configuration and external dependencies](#configuration-and-external-dependencies)
17. [Troubleshooting](#troubleshooting)
18. [Testing and verification](#testing-and-verification)
19. [Business impact and future potential](#business-impact-and-future-potential)
20. [Future roadmap](#future-roadmap)
21. [Submission and acknowledgements](#submission-and-acknowledgements)

---

## Project overview

**WorkOS AI** is a web-based operations workspace for small service businesses in India. It gives a business owner one place to manage customers, technicians, services, materials, jobs, appointments, quotations, invoices and payments, and it gives that business's customers a separate portal to request services, approve quotations and follow their jobs and invoices.

**Who it is for**

| User | What they use WorkOS AI for |
| --- | --- |
| Business owner or service coordinator | Running day-to-day operations from the **Owner portal**, by mouse, keyboard or voice |
| Customer of that business | Requesting services and responding to quotations from the **Customer portal** |

**What it coordinates.** A service request from a customer becomes a job; the job is quoted, accepted by the customer, staffed with a qualified technician, scheduled, carried out, invoiced and paid. Materials reserved for the job are tracked in inventory along the way, and the dashboard reports revenue, outstanding balances and workload.

**Why voice.** Many owners of small service businesses are on the phone or on site most of the day and are not comfortable with long forms. WorkOS AI places a persistent **AI command bar** at the bottom of every owner page. The owner can dictate a request with **Wispr Flow** (for example, *"Increase cleaning solution stock by 20 litres"*), and the AI agent navigates to the right page, opens the existing form and fills it in.

**How the agent assists.** The agent operates the same user interface the owner sees. It can read business records and prepare changes, but it **cannot save anything by itself**: every change is shown on an approval card and is only submitted when the owner presses **Approve & submit** (or the form's own confirm button).

**How the two portals cooperate.** Both portals belong to the same organization in the database. A customer's request appears in the owner's *Service requests* page; a quotation the owner publishes appears in the customer's *Quotations* page; the customer's acceptance unlocks the next step for the owner. Both portals poll the backend every five seconds, so changes made in one portal appear in the other without a manual refresh.

**Why AC servicing.** AC servicing is a common, repeatable service in Indian cities that touches every part of the workflow: a skilled technician, a time slot at the customer's address, consumable materials (for example, cleaning solution), a quotation and an invoice. It is a compact domain that exercises the whole system.

**Extending to other businesses.** Nothing in the data model is specific to air conditioners. Skills, service categories, services, materials and prices are all configured by the owner, so the same workflow can describe appliance repair, electrical work, plumbing or equipment maintenance. These are potential domains, not verified deployments.

---

## Problem statement

Small service businesses commonly face the following operational problems:

- **Fragmented customer information.** Customer details, addresses and service history are spread across phone contacts, chat threads and notebooks.
- **Manual service coordination.** Each request requires remembering who is free, who has the right skill and which materials are needed.
- **Unstructured communication.** Requests, prices and confirmations are exchanged informally, which makes it hard to see what was agreed.
- **Inventory tracking difficulties.** It is difficult to know how much stock is free versus already committed to upcoming jobs.
- **Technician scheduling.** Double-booking and assigning a technician without the required skill are easy mistakes.
- **Quotation delays.** Preparing and sending a quotation by hand slows down the start of work.
- **Billing and payment reconciliation.** Partial payments, outstanding balances and overdue invoices are hard to track without a ledger.
- **Dependence on paper records and spreadsheets.** These do not enforce any business rules and are hard to share.
- **Language and digital literacy barriers.** Many owners and staff are more comfortable speaking than typing, and more comfortable in their own language than in English.
- **Excessive administrative work.** Time spent on data entry is time not spent on service delivery.

---

## Proposed solution

| Challenge | How WorkOS AI addresses it |
| --- | --- |
| Data entry is slow | **Voice-first input**: dictate into the AI command bar with Wispr Flow; the agent opens and fills the correct form |
| Coordination is manual | **AI-assisted operations**: the agent can find qualified technicians, check stock, check invoice eligibility and prepare the next step |
| Rules are not enforced | **Structured workflows**: a job can only move forward when its prerequisites are met (accepted quotation, assigned technician, scheduled visit) |
| Records are scattered | **Centralized records** in Supabase PostgreSQL, scoped to one organization |
| Customers are outside the system | **Separate owner and customer portals** with role-specific backend endpoints |
| AI could make mistakes | **Human-in-the-loop approval**: the agent prepares; only the owner's click saves |
| Two people work at once | **Near-real-time synchronization** through 5-second background polling |
| Language barriers | **Multilingual guided assistance**: a narrated tour of the owner portal in six Indian languages |

**An agent, not a chatbot.** A conventional chatbot answers questions in text. The WorkOS AI agent is connected to a registry of authorized tools that operate the real application: it navigates pages, searches lists, opens records, opens only the operations the interface offers for a record's current state, fills in form fields and prepares a submission. The owner remains the only one who can commit a change.

---

## Quick start for judges

There are two ways to evaluate WorkOS AI. **Method A requires no installation.**

### Method A: Live application

1. Open **https://workos-ai-fawn.vercel.app**
2. Choose **Business owner** or **Customer** on the welcome screen.
3. Sign in with the [demo credentials](#judge-demo-credentials).

No installation, `.env` file or API key is needed to use the hosted application.

### Method B: Docker

**Prerequisites**

- Git
- Docker with Docker Compose (for example, Docker Desktop)
- An internet connection
- A modern web browser (Chrome, Edge or Firefox)

**Run**

```bash
git clone https://github.com/ematty246/WorkOS-AI.git
cd WorkOS-AI
docker compose up --build
```

When the container reports that the preview server is listening, open:

```
http://localhost:5173
```

**Stop**

```bash
docker compose down
```

**What the Docker setup actually runs**

```mermaid
flowchart LR
    subgraph Local["Your computer"]
        Browser["Web browser<br/>http://localhost:5173"]
        Container["Docker container: frontend<br/>node:24-alpine<br/>vite preview on port 5173"]
    end
    subgraph Cloud["Hosted services"]
        API["FastAPI backend<br/>backend-liart-kappa-78.vercel.app"]
        Supa["Supabase<br/>Auth and PostgreSQL"]
        Puter["Puter.js AI"]
        Audio["Narration MP3 files<br/>bundled in the image"]
    end
    Browser --> Container
    Browser -->|"REST API calls"| API
    API --> Supa
    Browser -->|"AI requests"| Puter
    Container -.-> Audio
```

- `docker-compose.yml` defines **one service, `frontend`**. It builds `frontend/Dockerfile` (`npm ci`, `npm run build`) and serves the production build with `vite preview` on port 5173, bound to `127.0.0.1`.
- The build argument `VITE_API_BASE_URL` points the frontend at the **deployed FastAPI backend**, which in turn uses the **online Supabase project**.
- Docker does **not** start a local backend or a local database, and the application does not work offline. A `backend/Dockerfile` exists in the repository but is not used by `docker-compose.yml`.
- **No `.env` file or secret key is required** to build or start the Docker frontend. The only configuration it needs (the backend URL) is a public build argument.
- Keep port **5173**: the backend only accepts browser requests from an allow-list of origins that includes `http://localhost:5173` and `http://127.0.0.1:5173`.

---

## Judge demo credentials

Both demo accounts belong to the same fictional organization, **WorkOS Demo Services**.

| Role | Email | Password | Hosted login | Local Docker login |
| --- | --- | --- | --- | --- |
| **Business owner** | `TO_BE_PROVIDED_OWNER_EMAIL` | `TO_BE_PROVIDED_OWNER_PASSWORD` | [workos-ai-fawn.vercel.app/owner/login](https://workos-ai-fawn.vercel.app/owner/login) | `http://localhost:5173/owner/login` |
| **Customer** | `TO_BE_PROVIDED_CUSTOMER_EMAIL` | `TO_BE_PROVIDED_CUSTOMER_PASSWORD` | [workos-ai-fawn.vercel.app/customer/login](https://workos-ai-fawn.vercel.app/customer/login) | `http://localhost:5173/customer/login` |

**Recommended setup:** open the owner portal in a normal browser window and the customer portal in a separate **private / incognito window**. This keeps the two sign-ins independent and lets you watch changes appear in both portals side by side.

> [!IMPORTANT]
> - These are **shared, publicly documented, fictional test accounts**.
> - Do **not** enter real personal information (names, phone numbers, addresses or payment references).
> - Do **not** change the demo passwords or account details.
> - Other evaluators may use the same workspace at the same time, so records, stock levels and totals may differ from the examples in this README. Use the search box on each page to find your own records.

---

## System architecture

WorkOS AI has a **React single-page application** (the owner portal, the customer portal, the AI agent and the voice guide), a **FastAPI backend** that enforces authentication, roles and business rules, and **Supabase** for authentication and PostgreSQL storage.

**AI processing happens in the browser.** The agent's orchestrator, tool registry, tool selection and approval logic run in the frontend (`frontend/src/ai`). Language-model calls go from the browser to **Puter.js**. The FastAPI backend contains no AI code; it only receives the same authenticated REST requests that a human click would send.

```mermaid
flowchart TB
    Owner(["Business owner"])
    Customer(["Customer"])
    Wispr["Wispr Flow<br/>desktop dictation app"]

    subgraph FE["React frontend in the browser"]
        direction TB
        OwnerUI["Owner portal<br/>pages, records and forms"]
        CustUI["Customer portal"]
        Bar["AI command bar"]
        subgraph Agent["AI agent - runs in the browser"]
            Orchestrator["Orchestrator"]
            Selector["Tool selector<br/>picks relevant modules"]
            Registry["Tool registry<br/>UI tools and data tools"]
        end
        Approval["Approval card<br/>owner reviews exact values"]
        Tour["Voice Guide<br/>tour, highlighting and MP3 narration"]
        Sync["Sync engine<br/>polling every 5 seconds"]
    end

    Puter["Puter.js<br/>cloud LLM, model gpt-6-luna"]

    subgraph BE["FastAPI backend - Vercel"]
        Routes["REST API<br/>owner and customer routers"]
        Guards["Bearer token check<br/>role and organization scoping"]
    end

    SupaAuth["Supabase Authentication"]
    SupaDB[("Supabase PostgreSQL<br/>tables and RPC functions")]

    Owner -->|"speaks"| Wispr
    Wispr -->|"types transcribed text"| Bar
    Owner -->|"types or clicks"| OwnerUI
    Customer --> CustUI

    Bar --> Orchestrator
    Orchestrator --> Selector --> Registry
    Orchestrator <-->|"prompt and tool calls"| Puter
    Registry -->|"navigate, open and fill forms"| OwnerUI
    Registry -->|"read-only GET requests"| Routes
    OwnerUI --> Approval
    Approval -->|"owner clicks Approve"| Routes
    OwnerUI -->|"owner confirms a form"| Routes
    CustUI --> Routes
    Tour -.->|"highlights"| OwnerUI

    Sync -->|"GET requests"| Routes
    Routes --> Guards
    Guards --> SupaAuth
    Guards --> SupaDB
    Sync -->|"updated records"| OwnerUI
    Sync -->|"updated records"| CustUI
```

**Key facts verified in the source code**

| Concern | Implementation |
| --- | --- |
| Authentication | `POST /api/auth/{owner\|customer}/login` signs in through Supabase Auth; the frontend stores the session in `sessionStorage` and renews it 30 seconds before expiry |
| Authorization | Every business route depends on `require_owner` or `require_customer`; the user's organization is read from their `profiles` row, never from the request |
| Tenant scoping | The backend `Store` class adds `organization_id = <user's organization>` to every query and insert |
| Business rules | PostgreSQL functions (`workos_create_job`, `workos_reserve`, `workos_assign`, `workos_status`, `workos_quotation`, `workos_invoice`, `workos_payment`, among others) use row locks and status checks |
| Synchronization | Polling of existing GET endpoints (no WebSockets and no Supabase Realtime) |
| AI | Puter.js loaded from `https://js.puter.com/v2/` in the browser; fixed model `gpt-6-luna` |
| Voice input | Wispr Flow is a separate dictation app that types into the focused input; WorkOS AI has no embedded speech recognition |
| Narration | Pre-generated MP3 files in `frontend/public/narration/`; no text-to-speech service is called at runtime |

---

## User roles and capabilities

WorkOS AI has **two authenticated roles: owner and customer.** Technicians are employee records managed by the owner; **there is no technician login or technician portal.**

### Business owner

The owner portal (`/owner`) groups its pages in the sidebar as follows.

| Group | Page | Verified capabilities |
| --- | --- | --- |
| Workspace | **Overview** | KPIs (active jobs, scheduled appointments, monthly revenue, outstanding), job progress, today's schedule, recent jobs, recent activity, inventory alerts, employee workload |
| Workspace | **Service requests** | View customer requests; **Approve request** (creates a job) or **Reject request** (with a reason) while the request is pending |
| Workspace | **Jobs** | Create jobs manually; view the job stepper and workflow requirements; move the job through allowed statuses; assign technicians; add or reserve materials; add progress updates; create quotations, appointments and invoices when allowed |
| Workspace | **Schedule** | Agenda or table view of appointments by day or week; create, edit and cancel appointments |
| Management | **Customers** | Create, edit, search and deactivate customer records; view each customer's job history |
| Management | **Employees** | Employees tab: create, edit and deactivate employees, map skills with proficiency and experience. Skills tab: create skills |
| Management | **Services** | Services tab: create services with category, required skill, base price, duration and tax, and map required materials. Categories tab: create categories |
| Management | **Inventory** | Create and edit materials, **Adjust stock** (add or deduct), see on-hand, reserved and free stock and low-stock alerts |
| Finance | **Quotations** | Edit drafts, **Approve quotation** (internal check), **Publish quotation** (sends it to the customer), reject internal quotations, create an invoice from an accepted quotation |
| Finance | **Invoices** | Edit drafts, **Issue invoice**, **Record payment**, view payment progress and overdue status |
| Finance | **Payments** | List of recorded payments |
| Administration | **Analytics** | Daily revenue from completed payments (last 7 or 30 days), job statistics, employee workload, inventory usage |
| Administration | **Settings** | Edit business details and regional preferences; copy the **customer registration link**; configure the Voice Guide |
| All pages | **AI command bar** | Natural-language and voice commands (see [Voice-first AI evaluation](#voice-first-ai-evaluation)) |
| All pages | **Voice Guide** | Narrated, highlighted tour in six languages and an **Explain this page** button |

The owner **cannot** accept or reject a published quotation on the customer's behalf. The backend returns `403 Quotation acceptance must be performed by the customer.` for `POST /api/quotations/{id}/accept`.

### Customer

The customer portal (`/customer`) is read-mostly and only shows records that belong to the signed-in customer.

| Page | Verified capabilities |
| --- | --- |
| **Overview** | Counts of service requests, active jobs and quotations to review |
| **Services** | Browse the business's active services with estimated price and typical duration; **Request service** |
| **Service requests** | Track requests; **Cancel** a request while it is still pending |
| **Jobs** | Job progress stepper, status timeline, scheduled appointments and assigned technician names |
| **Quotations** | View published quotations and line items; **Accept quotation** or **Reject quotation** (with a reason) |
| **Invoices** | View issued invoices, payment progress, balance due and payment history; print |
| **Profile** | Account details and the business the customer is registered with |

Customers cannot pay online from the portal. Payments are recorded by the owner (see [Phase L](#phase-l-payment-recording)).

### Customer records versus customer accounts

| | Customer record (directory entry) | Customer account (portal login) |
| --- | --- | --- |
| Created by | The owner, on **Customers → Create customer** (or by the AI agent with owner approval) | The customer, through the business's registration link |
| Can sign in | **No** | **Yes**, at `/customer/login` |
| Appears in owner's Customers list | Yes | Yes (a customer record is created during registration) |
| Linked to the other | **No.** Registration does not attach to an existing manual record | |

The registration link is shown on **Settings → Customer registration** and has the form:

```
https://workos-ai-fawn.vercel.app/customer/register?organization_id=<business id>
```

A customer account is permanently tied to the organization in that link. **For the demonstration, the customer account must be registered under the same organization as the owner account**, otherwise the customer will not see the owner's services and the owner will not see the customer's requests.

---

## Initial business setup

This section prepares **WorkOS Demo Services** for the end-to-end workflow. The same fictional scenario is used throughout this README.

| Item | Value used in this guide |
| --- | --- |
| Technician | **Karthik** |
| Skill | **AC Maintenance** |
| Service category | **AC Servicing** |
| Service | **Premium AC Maintenance**, 60 minutes, base price ₹1,000, tax 18% |
| Material | **AC Cleaning Solution**, unit `litre`, selling price ₹100 per litre |
| Material per service | 2 litres (required, not optional) |
| Initial stock | 20 litres |

> [!TIP]
> **Skip steps whose records already exist.** The shared demo workspace may already contain these records. Search each page first (for example, type `Karthik` on **Employees**) and reuse existing records instead of creating duplicates. Records are deactivated, not deleted, so duplicates remain visible.

Sign in at **/owner/login** before starting. Forms open from the **Create …** button at the top of each page; a record's actions appear when you click its row.

| # | Step | Where | Action and example input | Expected result |
| --- | --- | --- | --- | --- |
| 1 | Organization settings | **Administration → Settings** | Click **Edit workspace**. Confirm business name, **Currency** `INR` and **Timezone** `Asia/Kolkata`. Save. | Settings show the updated values. Currency must be a three-letter uppercase code; the timezone must be a valid IANA name. |
| 2 | Employee skill | **Management → Employees → Skills** tab | **Create skill**: Name `AC Maintenance`, Description `Split and window AC servicing` | Skill appears in the Skills list |
| 3 | Employee | **Employees → Employees** tab | **Create employee**: Full name `Karthik`, Phone `90000 11111` (fictional), Role `Technician`, Availability status `available`, Employment type `full_time`, Joining date a past date such as `2025-06-01`, Hourly rate `300` | Employee appears with an `EMP-…` code and status *available* |
| 4 | Skill mapping | Open **Karthik** → **Skills** section | **Add skill**: Skill `AC Maintenance`, Proficiency level `advanced`, Years of experience `3` | The skill is listed on Karthik's record |
| 5 | Service category | **Management → Services → Categories** tab | **Create category**: Name `AC Servicing` | Category appears in the list |
| 6 | Inventory material | **Management → Inventory** | **Create material**: Name `AC Cleaning Solution`, Unit `litre`, Minimum stock `5`, Purchase price `60`, Selling price `100` | Material appears with a `MAT-…` SKU and **0** on hand. Stock is not entered on this form. |
| 7 | Stock adjustment | Open **AC Cleaning Solution** | **Adjust stock**: choose **Add stock**, Quantity change `20` | On hand **20**, Reserved **0**, Free stock **20** |
| 8 | Service and skill requirement | **Services → Services** tab | **Create service**: Name `Premium AC Maintenance`, Category `AC Servicing`, Required skill `AC Maintenance`, Base price `1000`, Estimated duration minutes `60`, Tax percentage `18` | Service appears with an `SVC-…` code |
| 9 | Required material mapping | Open **Premium AC Maintenance** → **Materials** section | **Add material**: Inventory `AC Cleaning Solution`, Required quantity `2`, Is optional `false` | The mapping is listed on the service. Required (non-optional) materials are reserved automatically when a job is created for this service. |
| 10 | Registered customer verification | **Management → Customers** | Search for the demo customer's name | The demo customer appears. If it does not, register a customer through the link on **Settings → Customer registration** (see the note below). |

**Notes on validation and dependencies**

- A service needs a category (required). The required skill is optional, but when it is set, **only active, available employees who have that skill are offered** when assigning a technician to a job for that service.
- Only employees with availability status `available` can be assigned or booked.
- Quantities for service materials and job materials must be greater than zero. Tax percentage must be between 0 and 100.
- Inactive services, materials or employees cannot be used in new records (`409 Related record is inactive.`).
- **Registering a new customer (only if the demo customer is missing):** in a private window, open the registration link from Settings. The **Business ID** is filled in from the link. Enter full name, email, password (at least 8 characters), phone, address and city. Depending on the Supabase project's email settings, you may need to verify the email address before the first sign-in.

---

## Complete owner-to-customer business workflow

This is the main hands-on evaluation guide. It follows **one registered demo customer** through a complete service lifecycle. Keep the owner portal and the customer portal open in two windows (see [Judge demo credentials](#judge-demo-credentials)).

### Job state machine as implemented

The owner interface only offers a status change when its prerequisites are met (`frontend/src/services/workflow.ts`).

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending: request approved or job created
    pending --> awaiting_approval: optional internal step
    pending --> approved: needs accepted quotation
    awaiting_approval --> approved: needs accepted quotation
    approved --> assigned: needs an assigned technician
    assigned --> scheduled: needs a scheduled appointment for an assigned technician
    scheduled --> in_progress
    in_progress --> on_hold
    on_hold --> in_progress
    in_progress --> completed
    completed --> [*]
    pending --> cancelled
    approved --> cancelled
    assigned --> cancelled
    scheduled --> cancelled
    in_progress --> cancelled
    on_hold --> cancelled
```

| Document | Statuses in order |
| --- | --- |
| Service request | `pending` → `approved` (creates a job) · or `rejected` by the owner · or `cancelled` by the customer |
| Quotation | `draft` → `approved` (owner's internal check) → `sent` (published) → `accepted` or `rejected` by the customer |
| Invoice | `draft` → `issued` → `partially_paid` → `paid` (shown as `overdue` when past the due date with a balance) |

### End-to-end sequence

```mermaid
sequenceDiagram
    autonumber
    actor C as Customer
    participant CP as Customer portal
    participant OP as Owner portal
    actor O as Owner
    participant API as FastAPI backend
    participant DB as Supabase PostgreSQL

    C->>CP: Browse services and request Premium AC Maintenance
    CP->>API: POST /api/customer/service-requests
    API->>DB: Insert request with status pending
    OP->>API: Poll GET /api/service-requests every 5 s
    API-->>OP: New pending request and notification
    O->>OP: Approve request
    OP->>API: POST /api/service-requests/{id}/approve
    API->>DB: Mark request approved and create job with status pending
    O->>OP: Create quotation, approve it, publish it
    OP->>API: POST /api/quotations, then /approve and /publish
    API->>DB: Quotation draft to approved to sent
    CP->>API: Poll GET /api/customer/quotations
    C->>CP: Accept quotation
    CP->>API: POST /api/customer/quotations/{id}/accept
    API->>DB: Quotation sent to accepted
    O->>OP: Mark job Approved, assign Karthik, mark Assigned
    OP->>API: POST /api/jobs/{id}/status and /api/jobs/{id}/assignments
    O->>OP: Create appointment, mark Scheduled
    OP->>API: POST /api/appointments and /api/jobs/{id}/status
    O->>OP: Mark In progress, add update, mark Completed
    OP->>API: POST /api/jobs/{id}/status
    API->>DB: Consume reserved materials and close assignment and appointment
    O->>OP: Invoice the accepted quotation and issue it
    OP->>API: POST /api/invoices and /api/invoices/{id}/issue
    CP->>API: Poll GET /api/customer/invoices
    C->>CP: View invoice and balance due
    O->>OP: Record payment received
    OP->>API: POST /api/invoices/{id}/payments
    API->>DB: Insert payment and update balance and invoice status
    O->>OP: Review Overview and Analytics
```

### Phase A: Business setup

Complete the [Initial business setup](#initial-business-setup). At the end you should have Karthik (available, skilled in AC Maintenance), the Premium AC Maintenance service requiring 2 litres of AC Cleaning Solution, and 20 litres of free stock.

### Phase B: Customer service discovery

| Step | Role and portal | Page | Action | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| B1 | Customer · Customer portal | `/customer/login` | Sign in with the demo customer credentials | Customer overview with the business name in the header | — |
| B2 | Customer · Customer portal | **Services** | Find **Premium AC Maintenance** and open it | Service details with estimated price and typical duration (60 min) | — |

### Phase C: Service request

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| C1 | Customer · Customer portal | **Services → Premium AC Maintenance** | Click **Request service**. *Describe the problem:* `Split AC in bedroom is not cooling well and makes noise.` *Service address:* `12, 2nd Cross Street, Anna Nagar` (fictional; prefilled from the profile). *City:* `Chennai`. *Postal code:* `600040`. *Preferred appointment:* a date and time in the future. *Customer notes:* `Please call before arriving.` Submit. | Request created with a `REQ-…` code and status **pending** ("Waiting for review") | Within a few seconds the owner's **Service requests** sidebar item shows a pending count and a notification "New service request …" appears under the bell icon |

Description and service address are required (at least 5 characters). A preferred appointment, if given, must be in the future.

### Phase D: Request review

| Step | Role and portal | Page | Action | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| D1 | Owner · Owner portal | **Workspace → Service requests** | Open the new request without refreshing the page | Request details, customer and service | — |
| D2 | Owner · Owner portal | Request details | Click **Approve request** and confirm | Request status **approved**; a new job is created with status **pending** and appears on **Jobs** | Customer's **Service requests** shows the request as approved and **Jobs** lists the new job ("Job created") |
| D3 | Owner · Owner portal | **Management → Inventory** | Open AC Cleaning Solution | Reserved **2**, Free stock **18**, On hand still **20** | — |

**Stock reservation.** `workos_create_job` reserves every non-optional service material for the new job (`job_materials` status `reserved`) and fails with *Insufficient free stock* if free stock is too low. Reservation does not reduce on-hand stock; it reduces free stock. The approval itself runs in the database function `workos_approve_service_request`, which is not included in the repository's SQL file; step D3 is the way to confirm the reservation in the live workspace.

To decline instead, use **Reject request** and enter a reason of at least 5 characters. The customer can also **Cancel** a request while it is still pending.

### Phase E: Quotation creation

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| E1 | Owner · Owner portal | **Jobs** → open the new job | Review **Workflow requirements**: *Quotation accepted by customer* is not yet met | Job stepper at **Pending** | — |
| E2 | Owner · Owner portal | Job details | Click **Create quotation**. Leave *custom items* unticked so the job's service and material charges are used. *Valid until:* a future date. Optional notes and terms. Submit. | Quotation created with status **draft**. Default lines: Premium AC Maintenance 1 × ₹1,000 and AC Cleaning Solution 2 × ₹100. Subtotal ₹1,200, tax at 18% ₹216 | Not visible to the customer yet |
| E3 | Owner · Owner portal | **Finance → Quotations** → open the quotation | Click **Approve quotation** | Status **approved** (internal check only) | Still not visible to the customer |
| E4 | Owner · Owner portal | Same quotation | Click **Publish quotation** | Status **sent** | Customer's **Quotations** page lists it with "Your response is needed" |

Only **draft** quotations can be edited. Only **approved** quotations can be published. The owner can **Reject quotation** while it is draft, awaiting approval or approved, but not after it has been sent.

### Phase F: Customer quotation decision

| Step | Role and portal | Page | Action | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| F1 | Customer · Customer portal | **Quotations** → open the quotation | Review line items, tax, total and validity | Quotation details | — |
| F2 | Customer · Customer portal | Same quotation | Click **Accept quotation** and confirm | Status **accepted** | Owner receives "Quotation … was accepted by the customer"; on the job, *Quotation accepted by customer* is now met |

**Rejection (optional, separate test):** **Reject quotation** requires a reason of at least 5 characters and sets the status to **rejected**. The owner then cannot approve the job with that quotation and would need to create, approve and publish a new one.

Only the customer can accept or reject a published quotation. The owner and the AI agent cannot do it on the customer's behalf.

### Phase G: Job approval and technician assignment

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| G1 | Owner · Owner portal | **Jobs** → open the job | Click **Mark job Approved** and confirm | Job status **approved** | Customer's job timeline shows "Job approved" |
| G2 | Owner · Owner portal | Job details → **Assignments** | Click **Assign technician**. *Employee:* `Karthik`. *Assignment role:* `primary`. Submit. | Assignment created with status **assigned** | — |
| G3 | Owner · Owner portal | Job details | Click **Mark job Assigned** | Job status **assigned**; *Technician assigned* is met | Customer's job shows Karthik as the technician |

The technician list in the assignment form only contains employees who are **active**, **available**, **not already assigned** to this job and, if the service has a required skill, **mapped to that skill**. If Karthik is missing, check his availability status and skill mapping.

### Phase H: Scheduling

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| H1 | Owner · Owner portal | Job details | Click **Create appointment**. *Title:* `Premium AC Maintenance visit`. *Scheduled start:* a future time, for example tomorrow `10:00`. *Scheduled end:* one hour later, `11:00`. *Employee:* `Karthik` (listed once start and end are set). *Status:* `scheduled`. *Location:* the service address. Submit. | Appointment created and visible on **Workspace → Schedule** | Customer's job lists the appointment |
| H2 | Owner · Owner portal | Job details | Click **Mark job Scheduled** | Job status **scheduled**; all three workflow requirements are met | Customer's job timeline shows "Appointment scheduled" |

Times are entered in the business timezone. The end time must follow the start time. The employee list only shows technicians who are assigned to the job **and** free in that time window (no other `scheduled`, `confirmed` or `in_progress` appointment overlaps).

### Phase I: Service execution

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| I1 | Owner · Owner portal | Job details | Click **Mark job In progress** | Job status **in_progress**; start time recorded | "Service started" |
| I2 | Owner · Owner portal | Job details → **Updates** | Click **Add update**. *Message:* `Filters cleaned, gas pressure normal.` *Progress percentage:* `60`. *Employee:* `Karthik`. | Update listed on the job | — |
| I3 | Owner · Owner portal | Job details | Click **Mark job Completed** | Job status **completed**. The reserved 2 litres are consumed; the assignment and appointment are marked completed | "Service completed" |
| I4 | Owner · Owner portal | **Inventory** → AC Cleaning Solution | Check stock | On hand **18**, Reserved **0**, Free stock **18** | — |

From **in_progress** a job can also be put **on hold** and resumed. Cancelling a job releases its reserved materials without consuming them. Completed and cancelled jobs cannot change status again.

### Phase J: Invoice generation

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| J1 | Owner · Owner portal | **Quotations** → open the accepted quotation (or **Jobs** → job → **Create invoice**) | Click **Invoice accepted quotation**. *Due date:* for example 7 days from today. Submit. | Invoice created with status **draft**; its lines, discount and tax are copied from the accepted quotation | Not visible to the customer yet |
| J2 | Owner · Owner portal | **Finance → Invoices** → open the invoice | Click **Issue invoice** | Status **issued**; balance due equals the invoice total | Customer's **Invoices** page lists it |

An invoice can only be created when the job is **completed**, it has an **accepted quotation** and there is **no other active invoice** for the job (one invoice per job). An invoice made from a quotation cannot be edited, and an issued invoice cannot be edited.

### Phase K: Customer invoice review

| Step | Role and portal | Page | Action | Expected result |
| --- | --- | --- | --- | --- |
| K1 | Customer · Customer portal | **Invoices** → open the invoice | Review items, tax, total, amount paid, **balance due** and due date | Payment progress at 0%, "No payments recorded yet". The page can be printed. |

### Phase L: Payment recording

> [!NOTE]
> **Payments are recorded manually by the owner.** WorkOS AI does not integrate with any bank, UPI app or payment gateway, does not move money and does not let the customer pay online. *Record payment* is a ledger entry for money the business has already received.

| Step | Role and portal | Page | Action and example input | Expected result | Other portal |
| --- | --- | --- | --- | --- | --- |
| L1 | Owner · Owner portal | **Invoices** → open the issued invoice → **Payments** | Click **Record payment**. *Amount:* a part of the balance, for example `500`. *Payment method:* `upi`. *Transaction reference:* `DEMO-REF-001` (fictional). | Payment `PAY-…` recorded; invoice status **partially_paid** | Customer sees the payment in **Payment history** and the reduced balance |
| L2 | Owner · Owner portal | Same invoice | **Record payment** for the remaining balance (method `cash`) | Invoice status **paid**, balance **0** | Customer sees the invoice as paid |

The amount must be greater than zero and not more than the balance due. Supported methods are `cash`, `upi`, `bank_transfer`, `credit_card`, `debit_card`, `cheque` and `other`. Each submission carries a one-time key, so a retried submission with the same values is not recorded twice.

### Phase M: Final business analytics

| Step | Role and portal | Page | What to check |
| --- | --- | --- | --- |
| M1 | Owner · Owner portal | **Workspace → Overview** | **Monthly revenue** includes the payments just recorded; **Outstanding** reflects unpaid invoice balances; job progress counts the job as completed |
| M2 | Owner · Owner portal | **Administration → Analytics** | Daily revenue chart (last 7 or 30 days), completed payments, job statistics, employee workload and inventory usage (AC Cleaning Solution used: 2) |

Revenue is calculated from **completed payments** (cash basis), not from invoice totals. Profit is not calculated.

---

## Voice-first AI evaluation

### How the voice pipeline works

```mermaid
sequenceDiagram
    autonumber
    actor O as Owner
    participant W as Wispr Flow app
    participant Bar as AI command bar
    participant A as Agent in the browser
    participant P as Puter.js LLM
    participant UI as Owner portal UI
    participant API as FastAPI backend

    O->>W: Speak a command
    W->>Bar: Type the transcribed text into the focused input
    O->>Bar: Press Enter
    Bar->>A: Command text and current screen context
    A->>A: Select relevant modules and tools
    loop Tool calls
        A->>P: Prompt with allowed tools
        P-->>A: Tool call
        A->>UI: Navigate, search, open record or form, fill fields
        A->>API: Read-only GET requests when needed
    end
    A->>UI: prepare_submission shows an approval card
    O->>UI: Review values and press Approve and submit, or Reject
    UI->>API: Authenticated write request only after the owner's click
    API-->>UI: Result
    UI-->>O: Updated record and agent summary
```

**Wispr Flow versus embedded speech recognition.** WorkOS AI does not contain a speech-recognition engine and does not access the microphone. Wispr Flow is a separate dictation application on the owner's computer that transcribes speech and types the text into whichever input has focus. The WorkOS AI command bar is designed for that input: the placeholder reads *"Ask anything or dictate with Wispr Flow..."*, **Enter** sends, and **Shift+Enter** adds a new line. Typing the same text produces exactly the same result.

### Step-by-step evaluation

1. **Install and open Wispr Flow** on your computer, sign in and allow it to type into other applications (follow Wispr Flow's own setup instructions). This step is optional: you can type instead.
2. **Sign in to the owner portal** at `/owner/login`.
3. **Connect Puter.** In the AI command bar at the bottom of the page, click **Connect Puter** and complete the Puter sign-in in the window that opens. The status dot turns green and reads **Connected**.
4. **Open the AI command interface.** The command bar is always present on owner pages; expand it if it is minimized.
5. **Focus the command input** by clicking it.
6. **Dictate a business command** with Wispr Flow (or type it), then press **Enter**.
7. **Review the AI interpretation.** The panel shows an execution trace of the steps it takes (for example, navigating to Inventory and opening a record).
8. **Review the proposed operation.** For any change, an approval card lists the operation, the target record and each field's before and after values. The form itself is highlighted on screen.
9. **Approve or reject.** Press **Approve & submit** to save, or **Reject** to cancel. You can also say or type *"Cancel this"*.
10. **Verify the result** on the corresponding page (for example, the stock level on **Inventory**).

The AI cannot run while the Voice Guide tour is active; exit the tour first.

### Example commands

All examples below map to tools in the agent's registry (`frontend/src/ai/tools/ui.ts` and `frontend/src/ai/tools/data.ts`). Names in angle brackets stand for records in your workspace.

| # | Command (spoken or typed) | Module | What the agent does | Owner approval |
| --- | --- | --- | --- | --- |
| 1 | *Show today's business summary.* | Dashboard | Reads dashboard KPIs, recent jobs and activity (`get_dashboard`) | Not required (read-only) |
| 2 | *Show pending service requests.* | Service requests | Opens **Service requests** filtered to pending | Not required |
| 3 | *Approve the pending service request from \<customer name\>.* | Service requests | Finds the request, opens **Approve request** and prepares it | **Required** |
| 4 | *Show available technicians.* | Employees | Lists employees whose availability status is available | Not required |
| 5 | *Which technicians can do the Premium AC Maintenance job?* | Employees | Finds active, available employees with the service's required skill (`find_qualified_technicians`) | Not required |
| 6 | *Check available stock for AC Cleaning Solution.* | Inventory | Shows on-hand, reserved and free stock | Not required |
| 7 | *Which materials are running low?* | Inventory | Lists items at or below minimum stock (`get_inventory_alerts`) | Not required |
| 8 | *Increase AC Cleaning Solution stock by 10 litres.* | Inventory | Opens **Adjust stock** with +10 | **Required** |
| 9 | *Add a customer named Arun Kumar, phone 98765 43210, city Chennai.* | Customers | Opens **Create customer** and fills the stated fields only. This creates a directory record, **not** a portal login. | **Required** |
| 10 | *Create an employee named Priya, phone 90000 22222, role Technician.* | Employees | Opens **Create employee** and fills the stated fields | **Required** |
| 11 | *Add an inventory material called Copper Pipe, unit metre, selling price 250.* | Inventory | Opens **Create material** and fills the stated fields | **Required** |
| 12 | *Create a service category called AC Installation.* | Services | Opens **Create category** | **Required** |
| 13 | *Prepare a quotation for job \<job code\>.* | Quotations | Opens the job's **Create quotation** operation (only if the job is not completed or cancelled) | **Required** |
| 14 | *Publish the approved quotation for \<customer name\>.* | Quotations | Opens **Publish quotation** on that quotation | **Required** |
| 15 | *What is still needed before job \<job code\> can start?* | Jobs | Explains the job's status and unmet requirements (`get_job_workflow`) | Not required |
| 16 | *Schedule Karthik for job \<job code\> tomorrow from 10 AM to 11 AM.* | Schedule | Opens **Create appointment**, resolves the time in the business timezone and selects Karthik if he is assigned and free | **Required** |
| 17 | *Can I invoice job \<job code\> yet?* | Invoices | Checks completion, accepted quotation and existing invoices (`check_invoice_eligibility`) | Not required |
| 18 | *Show outstanding invoices.* | Invoices | Lists invoices with a balance due | Not required |
| 19 | *Record a UPI payment of 500 rupees for invoice \<invoice number\>, reference DEMO-REF-002.* | Payments | Opens **Record payment** on that invoice. Only for money already received. | **Required** |
| 20 | *Show this month's revenue.* | Analytics | Totals completed payments for the current month (`get_analytics`) | Not required |
| 21 | *Cancel this.* | Any | Closes the open form and withdraws any pending approval (`close_active_form`) | Not required |

**Behaviour to expect**

- The agent fills **only the values you state**. If a required field is missing, it asks for it instead of inventing a value.
- If several records match a name, it lists them and asks which one you mean.
- If an operation is not available in the record's current state (for example, approving a job without an accepted quotation), the agent explains why instead of working around it.
- The agent replies in the owner's language when the owner writes in English, Tamil, Hindi or a mix (as instructed in its system prompt). Reliability in other languages has not been evaluated.
- Read-only navigation (opening pages, searching, opening records) happens without approval because it does not change data.

---

## Human-in-the-loop and responsible AI

The following controls are implemented in the source code. No formal security certification or independent security audit has been performed.

| Control | Implementation |
| --- | --- |
| **Authorized operations only** | The agent can only call tools in its registry. Tools are grouped by module, and each request only exposes the modules relevant to the command and current page (`tool-selector.ts`). |
| **Same rules as the UI** | Record operations offered to the agent are generated by the same function that produces the buttons the owner sees (`services/operations.ts`). The agent cannot open an operation the UI would not offer for that record's state. |
| **Approval before every write** | All creates, edits, deactivations, approvals, status changes, stock adjustments and payments go through `prepare_submission`, which only shows an approval card. Saving starts only from a trusted click on **Approve & submit** or the form's confirm button; text such as "yes, save it" in chat is not treated as approval. |
| **Review of generated values** | The approval card lists every changed field with its previous and new value. Phone numbers and email addresses are masked in the card. |
| **Binding and invalidation** | An approval is bound to the specific form, a hash of the exact payload, the signed-in owner and organization, and the operation still being offered. If the values or the record change, the approval becomes stale and the owner must re-confirm (**I reviewed the new values**). |
| **Rejection and cancellation** | **Reject** on the approval card, *"Cancel this"* in chat, or closing the form withdraws the pending operation. A **Stop** button aborts a running agent request. |
| **Data minimization** | Tool results are scrubbed before being sent to the model: organization and user ids, tokens, passwords, emails, phone numbers and image URLs are removed. Record content is treated as untrusted data, not instructions. |
| **Owner and customer separation** | Owner routes require the `owner` role and customer routes require the `customer` role (`authorization.py`). Customer endpoints only return records linked to the signed-in customer. The AI command bar exists only in the owner portal. |
| **Customer-only acceptance** | Quotation acceptance and rejection are customer endpoints; the owner endpoint returns `403`. |
| **Tenant isolation** | The organization is derived from the authenticated user's profile and applied to every backend query (`database.py`). |
| **Business validation** | Pydantic schemas reject unknown fields (`extra="forbid"`) and enforce types, ranges and formats. PostgreSQL functions lock rows and enforce stock, status and balance rules. |
| **Payment safety** | Payments require an amount within the balance due, and a one-time request key prevents duplicate recording on retry. The agent is instructed to record only payments the owner confirms were received and never to resubmit a payment with an uncertain outcome. |
| **Origin checks** | The backend rejects browser requests from origins outside its allow-list and only accepts configured host names. |

> [!NOTE]
> As stated in `frontend/src/ai/approvals/manager.ts`, the approval boundary is enforced **in the browser**. It is a safety and usability control for the agent, not a server-side guarantee. The backend's authentication, role checks and business validation remain the authority for every request.

---

## Multilingual assistance

WorkOS AI provides three distinct kinds of language support. They should not be confused.

| Kind | Scope | Languages |
| --- | --- | --- |
| **Guided assistance (WorkOS Voice Guide)** | Narrated, highlighted tour of the **owner portal**, its pages, forms and fields | English, Tamil, Hindi, Telugu, Malayalam, Kannada |
| **Interface localization** | The application interface (menus, buttons, forms) is in **English**. Only the Voice Guide's own controls and narration are translated. | English |
| **AI conversation** | The agent is instructed to reply in the owner's language | English, Tamil, Hindi or a mix (per the system prompt) |

### Supported narration languages

| Language | Native name | Pre-generated voice |
| --- | --- | --- |
| English | English | `en-IN-NeerjaNeural` |
| Tamil | தமிழ் | `ta-IN-PallaviNeural` |
| Hindi | हिन्दी | `hi-IN-SwaraNeural` |
| Telugu | తెలుగు | `te-IN-ShrutiNeural` |
| Malayalam | മലയാളം | `ml-IN-SobhanaNeural` |
| Kannada | ಕನ್ನಡ | `kn-IN-SapnaNeural` |

Each language has **330 narration clips** listed in `frontend/public/narration/manifest.json`, all marked as generated.

### How to use the Voice Guide

1. **Start the guided tour.** The first time you open the owner portal in a browser, a **WorkOS Voice Guide** welcome window appears (if you stopped a tour midway, it offers to resume instead). Choose a language, optionally press **Listen to the voice**, then press **Start guided tour**. Audio never plays until you press a button.
2. **Change the language.** Use the language grid in the welcome window, or go to **Settings → WorkOS Voice Guide** and choose a language. Speed, volume and mute are available there and in the tour's settings menu.
3. **Restart or resume.** **Settings → WorkOS Voice Guide** offers **Restart full tour** and, if a tour was interrupted, **Resume tour**.
4. **Explain one page.** Pages have an **Explain this page** button that replays the guide for that page only.
5. **Navigate the tour** with Previous, Play/Pause, Replay and Next; press **Esc** to exit.

**What the tour does**

- **Audio narration** from pre-generated MP3 files, with on-screen subtitles.
- **Interface highlighting** with a pointer on the button or field being explained.
- **Business workflow guidance**, for example which statuses a job passes through and why an invoice needs a completed job and an accepted quotation.
- **Safe by design:** form previews in the tour are read-only and make no requests; nothing is saved or changed during the tour. If you have a form open, the guide asks you to close it yourself.

**Accessibility benefits.** Owners who are more comfortable listening than reading, or who prefer their own language, can learn the application without written training material. Subtitles accompany the audio, and playback speed can be reduced.

**Pre-generated narration.** The MP3 files were generated ahead of time by `frontend/scripts/generate_narration.py` using the `edge-tts` package. The web application only plays these static files and never calls a text-to-speech service at runtime. If a clip cannot be played, the tour shows the text and continues.

The customer portal does not include the Voice Guide.

---

## Data synchronization

WorkOS AI uses **HTTP polling** of the existing FastAPI GET endpoints. It does not use WebSockets or Supabase Realtime (`frontend/src/services/polling.ts`).

| Behaviour | Implementation |
| --- | --- |
| **Polling interval** | One polling cycle every **5 seconds** after the previous cycle finishes (recursive timer, so cycles never overlap) |
| **What is polled** | Owner portal: the resources needed by the current page, plus up to two inactive resources older than 60 seconds per cycle. Customer portal: the customer's own records. |
| **Request limits** | At most 4 concurrent polling requests; a request taking longer than 20 seconds is treated as a timeout |
| **Hidden tabs** | Polling pauses while the browser tab is hidden and resumes immediately when it becomes visible or regains focus |
| **After an operation** | A successful save triggers an immediate refresh of the affected resources; the **↻ Refresh records** button forces a full refresh |
| **Error handling** | Repeated failures use exponential backoff up to 60 seconds; the status pill changes to **Sync delayed**, **Reconnecting** or **Sync unavailable** |
| **Network reconnection** | Going offline shows **Offline**; the browser's online event triggers an immediate retry |
| **Session refresh** | The access token is renewed 30 seconds before expiry; a rejected refresh signs the user out |
| **Change notifications** | Owner: new service requests, cancelled requests, quotations accepted or rejected by the customer, new customers. These appear under the bell icon. |

The pill in the top bar reads **Auto-sync active** when polling is healthy; hovering over it shows the time of the last successful update.

Updates usually appear within a few seconds, but delivery time depends on network conditions and backend response time. Polling is not instantaneous and no fixed delay is guaranteed.

**Demonstrating synchronization**

1. Place the owner window and the customer (private) window side by side.
2. In the customer window, submit a service request.
3. Without touching the owner window, watch the **Service requests** count and the bell icon update.
4. In the owner window, publish a quotation; watch it appear on the customer's **Quotations** page.
5. Accept it as the customer; watch the owner's notification and the job's requirement checklist update.

---

## Technology stack

Versions are taken from `frontend/package-lock.json`, `backend/requirements.txt` and the Dockerfiles.

| Technology | Application layer | Purpose |
| --- | --- | --- |
| React 19.3 | Frontend | User interface for both portals |
| TypeScript 6.0 | Frontend | Typed application code |
| Vite 8.4 | Frontend build | Development server, production build and `vite preview` server |
| React Router 7.18 | Frontend | Owner and customer routes |
| Tailwind CSS 4.3 (with `@tailwindcss/vite`) | Frontend | Styling, together with project CSS files |
| lucide-react 1.81 | Frontend | Icons |
| Puter.js (loaded from `js.puter.com/v2`) | AI, in the browser | Puter sign-in and LLM chat with tool calling; model `gpt-6-luna` |
| Wispr Flow | Voice input, external app | Speech-to-text dictation into the command bar |
| Pre-generated MP3 narration (edge-tts, offline generation script) | Narration | Voice Guide audio in six languages |
| FastAPI 0.165 | Backend | REST API, validation and authorization |
| Pydantic 2.14 | Backend | Request schemas and validation |
| Uvicorn 0.54 | Backend | ASGI server (used by `backend/Dockerfile`) |
| supabase-py 2.34 (with supabase-auth, postgrest) | Backend | Database and authentication client |
| httpx 0.28 | Backend | HTTP client used by the Supabase client |
| Supabase Authentication | Authentication | Email and password sign-up, sign-in and token refresh |
| Supabase PostgreSQL | Database | Business data and PL/pgSQL business functions |
| Python 3.12 | Backend runtime | `python:3.12-slim` image in `backend/Dockerfile` |
| Node.js 24 | Frontend container | `node:24-alpine` image in `frontend/Dockerfile` |
| Docker and Docker Compose | Containers | Local frontend build and run |
| Vercel | Deployment | Hosted frontend (`frontend/vercel.json` SPA rewrite) and hosted backend |

---

## Repository structure

```
WorkOS-AI/
├── README.md                         This document
├── docker-compose.yml                Builds and runs the frontend container on port 5173
├── .gitignore
├── backend/                          FastAPI backend
│   ├── Dockerfile                    Python 3.12 image running Uvicorn (not used by docker-compose.yml)
│   ├── .env.example                  Environment variable names (no values)
│   ├── requirements.txt              Pinned Python dependencies
│   ├── app/
│   │   ├── main.py                   App setup, CORS, origin and host checks, error handlers, health and status routes
│   │   ├── auth.py                   Bearer token verification and profile loading
│   │   ├── authorization.py          require_owner / require_customer dependencies
│   │   ├── auth_routes.py            Owner and customer register, login, refresh and me
│   │   ├── database.py               Supabase clients and the organization-scoped Store
│   │   ├── contracts.py              Writable fields and generated Pydantic models
│   │   ├── catalog.json              Column types, choices and nullability used by contracts.py
│   │   ├── resources.py              Owner CRUD for business records, stock adjustment, availability, appointments
│   │   ├── service_requests.py       Owner review of service requests (approve and reject)
│   │   ├── finance.py                Job status changes, quotations, invoices and payments
│   │   ├── analytics.py              Dashboard and analytics endpoints
│   │   └── customer.py               Customer portal endpoints
│   └── sql/
│       └── business_transactions.sql PL/pgSQL functions for jobs, stock, assignments, quotations, invoices and payments
└── frontend/                         React + TypeScript + Vite application
    ├── Dockerfile                    Node 24 image: npm ci, build, vite preview on port 5173
    ├── vercel.json                   Single-page-application rewrite for Vercel
    ├── package.json / package-lock.json
    ├── index.html
    ├── vite.config.ts
    ├── public/
    │   ├── workos-logo.png           Project logo
    │   └── narration/                manifest.json and 330 MP3 clips per language (en, ta, hi, te, ml, kn)
    ├── scripts/
    │   └── generate_narration.py     Offline narration generator (edge-tts)
    └── src/
        ├── App.tsx                   Routing, portal shells, sync indicator and notifications
        ├── Workspace.tsx             Read-only preview shown when the backend is not connected
        ├── pages/                    Access (sign-in and registration), Business (owner pages), Customer, Overview (preview)
        ├── components/               Forms, records, charts, shell and shared UI
        │   └── ai/                   AI command bar, approval card, execution trace, AI provider
        ├── ai/                       Agent, orchestrator, tool registry and selector, tools, approvals, Puter provider
        ├── services/                 HTTP client, session refresh, polling, resource cache, workflow and operation rules
        ├── hooks/                    Workspace and polling hooks
        └── tour/                     Voice Guide: controller, overlay, audio engine, steps and language packs
```

---

## Configuration and external dependencies

### Dependencies and fallbacks

| Dependency | Required for | If it is unavailable |
| --- | --- | --- |
| **Hosted FastAPI backend** | All sign-in and all business data | The frontend shows **Read-only preview · Demonstration data** with sample records and a **Check connection** button. No real operations are possible. |
| **Supabase** (Auth and PostgreSQL) | Sign-in, registration and all database-backed operations | The backend's `/api/system/status` reports an error; the frontend shows **Workspace unavailable** with **Retry connection**. Database-backed features do not work offline. |
| **Puter.js** | The AI command bar only | The command bar shows *Not connected* or *Unavailable*. **All business operations remain available manually** through the normal pages and forms. |
| **Wispr Flow** | Voice dictation only | Type commands into the AI command bar instead. |
| **Docker** | Method B only | Use the live application (Method A). |
| **Internet connectivity** | Everything except viewing already-loaded static files | Sync shows **Offline** and retries when the connection returns. |
| **Pre-generated narration** | Voice Guide audio | Bundled with the frontend. If a clip fails to play, the tour shows subtitles and continues. |

### What each layer needs

| Concern | Requirement |
| --- | --- |
| **Starting the application** | No `.env` file or secret is needed for the hosted application or the Docker frontend. |
| **Authentication** | An owner or customer account in the WorkOS Demo Services organization (see [demo credentials](#judge-demo-credentials)). |
| **AI provider authentication** | A separate **Puter account** sign-in from the **Connect Puter** button. Puter credentials are handled by Puter and are not sent to the WorkOS backend. |
| **External service availability** | The hosted backend, Supabase and (for AI) Puter must be reachable. The AI uses a fixed model, `gpt-6-luna`; if Puter does not offer it, the command bar reports that the model is unavailable and does not switch models. |
| **Voice dictation** | Wispr Flow installed, signed in and permitted to type into the browser. |
| **Manual fallback** | Every operation the agent can prepare is also available as a normal button or form in the owner portal. |

### Environment variables

**Frontend** (build time)

| Variable | Purpose | Default |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Base URL of the FastAPI backend | `https://backend-liart-kappa-78.vercel.app` (set in `docker-compose.yml`, `frontend/Dockerfile` and `frontend/src/services/http.ts`) |

**Backend** (only needed to run your own backend; values are not published)

| Variable | Listed in `backend/.env.example` | Read by the code | Purpose |
| --- | --- | --- | --- |
| `SUPABASE_URL` | Yes | Yes | Supabase project URL |
| `SUPABASE_KEY` | Yes | Yes | Supabase key used by the server-side data client |
| `SUPABASE_ANON_KEY` | **No** | Yes | Supabase key used for authentication calls |
| `DEMO_ORGANIZATION_ID` | Yes | **No** | Not referenced by the current code |
| `ALLOWED_ORIGINS` | No | Yes (optional) | Extra comma-separated browser origins |
| `ALLOWED_HOSTS` | No | Yes (optional) | Extra comma-separated host names for the trusted-host check |
| `RENDER_EXTERNAL_HOSTNAME` | No | Yes (optional) | Added to trusted hosts when set |

> [!WARNING]
> Running a fully self-hosted backend and database is **not** supported from this repository alone. `backend/sql/business_transactions.sql` contains only part of the database logic. Table definitions and some functions the backend calls (`workos_register_owner`, `workos_register_customer`, `workos_approve_service_request`, `workos_quotation_transition`) are not included.

---

## Troubleshooting

| Problem | Likely cause | Solution |
| --- | --- | --- |
| `docker compose up` fails with "Cannot connect to the Docker daemon" | Docker Desktop is not running | Start Docker Desktop, wait until it reports that it is running, then run the command again |
| "port is already allocated" or "bind: address already in use" for 5173 | Another program (often a Vite dev server) uses port 5173 | Stop that program (`docker compose down` for an earlier run). Do not change the port, because the backend only accepts requests from origin `localhost:5173` / `127.0.0.1:5173`. |
| The container exits during `npm ci` or the build | No internet access or an interrupted download | Check the connection and run `docker compose up --build` again |
| Page shows **Read-only preview · Demonstration data** | The frontend cannot reach the backend | Check your internet connection, press **Check connection**, or open `https://backend-liart-kappa-78.vercel.app/api/health` to see whether the backend responds |
| Requests fail with "Origin not allowed" when running locally | The frontend is served from a port or host not on the backend's allow-list | Open the app at `http://localhost:5173` or `http://127.0.0.1:5173` |
| "Invalid credentials or email not verified." | Wrong email or password, or an unverified new registration | Re-check the credentials; verify the email of a newly registered account |
| "This account cannot access the owner portal" (or customer portal) | Signing in on the wrong portal | Owners use `/owner/login`; customers use `/customer/login` |
| Signed in as the wrong role in a window | Both roles used in the same browser session | Use a normal window for the owner and a private/incognito window for the customer |
| AI command bar shows **Not connected** | Puter is not signed in | Click **Connect Puter** and complete the sign-in; allow pop-ups for the site |
| AI reports the model is unavailable | Puter does not currently offer `gpt-6-luna` | Continue manually; retry later |
| "The AI assistant cannot run during the tour" | The Voice Guide is active | Exit the tour (Esc) and send the command again |
| Dictated text does not appear | Wispr Flow is not running, lacks permission, or the input is not focused | Click inside the command bar first; check that Wispr Flow is active and allowed to type into the browser; or type the command |
| Customer cannot see a quotation | It is still a draft or only approved | The owner must **Approve quotation** and then **Publish quotation**; only `sent` and later statuses are visible to customers |
| Customer sees no services or the owner does not see their requests | The customer registered under a different organization | Register the customer through the registration link from the owner's **Settings → Customer registration** |
| A manually created customer cannot sign in | Directory records have no login | The person must register through the registration link (this creates a separate customer record) |
| **Mark job Approved** is not offered | No accepted quotation for the job | Publish a quotation and have the customer accept it |
| Karthik does not appear when assigning a technician | Not available, inactive, already assigned, or missing the required skill | Check his availability status and skill mapping on **Employees** |
| No technician appears in the appointment form | Start and end not set, technician not assigned to the job, or busy in that window | Set both times, assign the technician first, or choose another time |
| **Create invoice** is not offered | Job not completed, no accepted quotation, or an invoice already exists | Complete the job; check **Quotations** and **Invoices** for the job |
| Dashboard or other portal takes time to update | Polling interval and network latency | Wait a few seconds or press **↻ Refresh records**; check the sync pill |
| Records, stock or totals differ from this README | Other judges use the same shared workspace | Search for your own records by name or code and follow their status |

---

## Testing and verification

### Manually reported by the project author

The following tests were reported as passed by the author. They were performed manually.

| Test | Reported result |
| --- | --- |
| Fresh clone from GitHub | Passed |
| Docker image build | Passed (approximately 77 seconds in one local environment; this is not a benchmark) |
| Docker container startup | Passed |
| Application opens on `localhost:5173` | Passed |
| Owner login | Passed |
| Registration | Passed |
| General application operations | Passed |
| Hosted frontend and backend connectivity | Passed |

### Checks performed while writing this README (29 November 2026, commit `83b8e3d`)

| Check | Result |
| --- | --- |
| Fresh `git clone` of the public repository | Succeeded |
| `npm ci` and `npm run build` (TypeScript build and Vite production build) in a copy of `frontend/` | Succeeded. Vite warns that the main JavaScript chunk is larger than 500 kB. |
| `vite preview` of the build: `/customer/login` and `/workos-logo.png` | Both returned HTTP 200 |
| `docker compose config` | Valid; one `frontend` service, build argument `VITE_API_BASE_URL`, port `127.0.0.1:5173` |
| Docker image build | **Not executed** (no Docker daemon available in the checking environment) |
| Backend Python files | Parsed without syntax errors (not executed) |
| `GET https://backend-liart-kappa-78.vercel.app/api/system/status` | Returned `{"mode":"connected","database_available":true,...}` |
| Narration manifest | 330 entries per language, all with status `ok` |

### Scope of testing

- The repository contains **no automated test suite** (no unit, integration or end-to-end tests).
- Not every feature, status transition or error path has been tested exhaustively.
- No load, performance or security testing has been performed.

---

## Business impact and future potential

**Intended benefits**

- **Reduced administrative workload:** dictating one sentence replaces navigating and filling a form.
- **Simplified service coordination:** the application tracks which step a job is at and what it still needs.
- **Easier digital adoption:** the agent operates the real interface, so owners learn the system by watching it work.
- **Language accessibility:** a narrated tour in six Indian languages lowers the barrier to first use.
- **Better operational visibility:** free versus reserved stock, outstanding balances and technician workload are visible at a glance.
- **Structured customer interactions:** requests, quotations and invoices are recorded and visible to both parties.
- **Support for small Indian service businesses:** INR currency, Indian time zones, UPI as a recorded payment method and Indian-language narration.

**Potential application domains** (not verified deployments)

Because skills, categories, services and materials are configured by the owner, the same workflow could support:

- Appliance repair
- Electrical servicing
- Plumbing
- Equipment maintenance
- Cleaning services

---

## Future roadmap

The following items are **planned or possible improvements. None of them are implemented.**

- Secure customer invitations and linking of existing customer records to portal accounts
- A technician portal (technicians currently have no login)
- *WorkOS Connect* communication module
- Official messaging integrations
- Production-grade notification delivery (current notifications exist only inside an open browser session)
- Expanded business-domain support and templates
- Improved AI reliability and systematic evaluation
- Server-side enforcement of all workflow prerequisites, a complete versioned database schema, and an automated test suite
- Further security and scalability testing

---

## Submission and acknowledgements

| Item | Link or detail |
| --- | --- |
| Hackathon | Wispr Flow Build for Bharat Hackathon (Theme: Livelihoods and Small Businesses) |
| GitHub repository | https://github.com/ematty246/WorkOS-AI |
| Live application | https://workos-ai-fawn.vercel.app |
| Demo video | `TO_BE_PROVIDED_DEMO_VIDEO_URL` |
| Pitch deck | `TO_BE_PROVIDED_PITCH_DECK_URL` |
| Author / team | `TO_BE_PROVIDED_AUTHOR_OR_TEAM_INFORMATION` |
| License | No license file is included in the repository |

**Acknowledgements.** WorkOS AI builds on Wispr Flow for voice dictation, Puter.js for in-browser AI access, Supabase for authentication and PostgreSQL, FastAPI, React, Vite and Tailwind CSS, and Vercel for hosting.
