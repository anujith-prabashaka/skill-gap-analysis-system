# AI-Based Skill Gap Analysis and Internship Recommendation System for IT Undergraduates in Sri Lanka

An AI-powered web platform that helps IT undergraduates in Sri Lanka identify the gaps in their skills, analyse real-time job market demand, and find internships that match their profile.

> Final year project for **6CS007 – Project and Professionalism**, BSc (Hons) Computing (Software Engineering Top-Up), CINEC Campus in partnership with the University of Wolverhampton.

---

## Table of Contents

1. [Problem Statement](#problem-statement)
2. [Key Features](#key-features)
3. [System Architecture](#system-architecture)
4. [Tech Stack](#tech-stack)
5. [Machine Learning Components](#machine-learning-components)
6. [Real-Time Job Market Analysis](#real-time-job-market-analysis)
7. [User Portals](#user-portals)
8. [Project Structure](#project-structure)
9. [Screenshots](#screenshots)
10. [Getting Started](#getting-started)
11. [API Overview](#api-overview)
12. [Testing](#testing)
13. [Design Decisions and Challenges](#design-decisions-and-challenges)
14. [Results](#results)
15. [Future Improvements](#future-improvements)
16. [Author](#author)

---

## Problem Statement

Many IT undergraduates in Sri Lanka do not know which skills employers currently demand, which skills they are missing, or which internships suit their profile. Searching manually through job boards is slow and does not tell a student *why* a role is or is not a good match.

This system solves that by:

1. Extracting skills automatically from a student's CV
2. Analysing real-time job market data
3. Calculating the student's **skill gap** against market demand
4. Recommending the most relevant internships

## Key Features

- **Automatic skill extraction** from CVs using a custom-trained spaCy Named Entity Recognition (NER) model
- **Skill gap analysis** that compares a student's skills against internship and job requirements
- **Internship recommendation engine** using TF-IDF vectorisation and cosine similarity, achieving **over 90% accuracy**
- **Real-time job market analysis** using live job listings fetched through the JSearch API
- **Three role-based portals:** Student, Company and Admin
- **Custom synthetic dataset** built around a 92-skill taxonomy, covering Sri Lankan universities and companies
- **Firestore-based caching** to manage external API quotas efficiently
- **FastAPI microservice backend** with automatic interactive API documentation

## System Architecture

```
                 +-----------------------------+
                 |   Web App (Firebase Hosting) |
                 |  Student | Company | Admin    |
                 +--------------+--------------+
                                |
                                v
                 +-----------------------------+
                 |   FastAPI Microservice       |
                 +------+--------------+-------+
                        |              |
          +-------------+              +----------------+
          v                                             v
 +------------------+                      +---------------------------+
 |  ML Engine       |                      |  Real-Time Job Analysis   |
 |  - spaCy NER     |                      |  - JSearch API            |
 |  - TF-IDF        |                      |  - Skill demand analysis  |
 |  - Cosine sim.   |                      |  - Firestore cache        |
 +--------+---------+                      +-------------+-------------+
          |                                              |
          +----------------------+-----------------------+
                                 v
                 +-----------------------------+
                 |  Firebase (Auth + Firestore) |
                 +-----------------------------+
```

## Tech Stack

| Area | Technologies |
|------|--------------|
| Machine Learning / NLP | Python, spaCy (NER), scikit-learn (TF-IDF, cosine similarity) |
| Backend | FastAPI (microservice architecture) |
| Frontend | HTML, CSS, JavaScript |
| Database and Hosting | Firebase (Authentication, Firestore, Hosting) |
| External Data | JSearch API (via OpenWeb Ninja) for live job listings |
| Tools | Git, GitHub, VS Code |

## Machine Learning Components

### 1. Skill Extraction (spaCy NER)

- A custom NER model identifies skills mentioned in a student's CV.
- Trained on a **custom synthetic dataset** created for this project, based on a **92-skill taxonomy** and including Sri Lankan universities and companies so the model understands the local context.
- Extracted skills are normalised to the taxonomy so that variations (for example "JS" and "JavaScript") map to the same skill.

### 2. Recommendation Engine (TF-IDF + Cosine Similarity)

- The student's skill profile and each internship or job description are converted into TF-IDF vectors.
- Cosine similarity ranks internships by how closely they match the student's profile.
- The engine achieved **over 90% accuracy** during evaluation.

### 3. Skill Gap Analysis

- Required skills for each internship or job are compared with the student's extracted skills.
- Skills the student lacks are returned as the **skill gap**, ordered by how often employers ask for them.

## Real-Time Job Market Analysis

In addition to the internships posted directly by companies on the platform, the system analyses **live job listings** from the market.

- Live job data is fetched using the **JSearch API (OpenWeb Ninja)**.
- Listings are processed to extract the skills employers are currently asking for.
- This produces up-to-date insight into **in-demand skills**, which feeds into the skill gap analysis and recommendations.
- To stay within API quota limits, responses are **cached in Firestore**, so repeated queries do not trigger new API calls.

> **Why JSearch?** The project originally planned to use the Adzuna API, but its coverage for Sri Lanka was limited. JSearch provided better coverage of Sri Lankan job listings.

## User Portals

### Student Portal
- Register and log in
- Upload CV or enter skills
- View extracted skills and skill gap
- See ranked internship recommendations with match scores
- View in-demand skills from real-time job market analysis

### Company Portal
- Register and manage company profile
- Post and manage internship opportunities
- Specify the skills required for each role

### Admin Portal
- Manage students, companies and internship listings
- Monitor system data and usage
- Manage the skill taxonomy

## Project Structure

```
skill-gap-analysis-system/
├── backend/              # FastAPI application and API routes
├── ml/                   # NER training, TF-IDF engine, evaluation scripts
├── data/                 # Custom synthetic dataset and skill taxonomy
├── frontend/             # Web app (Student, Company, Admin portals)
├── tests/                # Test cases
├── screenshots/          # Images used in this README
├── requirements.txt
├── .gitignore
└── README.md
```

*(Update the folder names above to match your actual project structure.)*

## Screenshots

| Student Dashboard | Skill Gap Result |
|-------------------|------------------|
| ![Student Dashboard](screenshots/student-dashboard.png) | ![Skill Gap](screenshots/skill-gap.png) |

| Internship Recommendations | Job Market Analysis |
|----------------------------|---------------------|
| ![Recommendations](screenshots/recommendations.png) | ![Job Market](screenshots/job-market.png) |

| Company Portal | Admin Portal |
|----------------|--------------|
| ![Company Portal](screenshots/company-portal.png) | ![Admin Portal](screenshots/admin-portal.png) |

*(Add your screenshots to the `screenshots/` folder and match these file names, or edit the names above.)*

## Getting Started

### Prerequisites

- Python 3.10 or higher
- A Firebase project (Authentication and Firestore enabled)
- A JSearch API key (from OpenWeb Ninja)
- Git

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/anujith-prabhashaka/skill-gap-analysis-system.git
   cd skill-gap-analysis-system
   ```

2. **Create and activate a virtual environment**
   ```bash
   python -m venv venv
   venv\Scripts\activate        # Windows
   source venv/bin/activate     # macOS / Linux
   ```

3. **Install dependencies**
   ```bash
   pip install -r requirements.txt
   python -m spacy download en_core_web_sm
   ```

4. **Configure environment variables**

   Create a `.env` file in the project root:
   ```
   FIREBASE_PROJECT_ID=your_firebase_project_id
   GOOGLE_APPLICATION_CREDENTIALS=path/to/your/serviceAccountKey.json
   JSEARCH_API_KEY=your_jsearch_api_key
   ```

   > **Security:** Never commit your `.env` file, API keys or Firebase service account key. They are listed in `.gitignore`.

5. **Run the backend**
   ```bash
   uvicorn main:app --reload
   ```
   - API: `http://127.0.0.1:8000`
   - Interactive docs: `http://127.0.0.1:8000/docs`

6. **Run the frontend**

   Open the frontend with a local server (for example, VS Code Live Server) or deploy it with Firebase Hosting:
   ```bash
   firebase deploy --only hosting
   ```

## API Overview

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/extract-skills` | Extract skills from CV text |
| POST | `/skill-gap` | Calculate skill gap for a student |
| POST | `/recommend` | Get ranked internship recommendations |
| GET | `/jobs/market-skills` | Get in-demand skills from live job data |

*(Replace these with your actual endpoint names. Full documentation is available at `/docs` when the server is running.)*

## Testing

The system was tested with a structured set of test cases covering:

- Skill extraction accuracy on sample CVs
- Recommendation ranking and match scores
- Skill gap calculation
- Student, Company and Admin portal functionality
- Real-time job data retrieval and caching behaviour

Run the automated tests (if available):
```bash
pytest tests/
```

## Design Decisions and Challenges

| Challenge | Decision |
|-----------|----------|
| The public Kaggle DataTurks resume dataset did not suit the Sri Lankan IT context | Built a **custom synthetic NER dataset** with a 92-skill taxonomy and Sri Lankan universities and companies |
| Adzuna API had poor coverage of Sri Lankan jobs | Switched to the **JSearch API (OpenWeb Ninja)** |
| External API quota limits | Implemented **Firestore-based caching** to avoid repeated calls |
| Firebase Storage required a billing tier | Designed the system to **bypass Firebase Storage** and process CV content without it |
| Keeping the backend modular and scalable | Used a **FastAPI microservice architecture** |

## Results

- Recommendation engine accuracy: **over 90%**
- Custom NER model trained on a purpose-built dataset for the Sri Lankan IT context
- Working Student, Company and Admin portals deployed on Firebase Hosting
- Live job market data integrated with caching for efficient API usage

## Future Improvements

- Learning-resource suggestions for each missing skill
- Support for more CV formats and layouts
- Expanding the skill taxonomy beyond IT roles
- Email notifications for new matching internships
- A larger real-world training dataset for the NER model

## Author

**T.M. Anujith Prabhashaka Thennakoon**
BSc (Hons) Computing, CINEC Campus | University of Wolverhampton

- GitHub: [@anujith-prabhashaka](https://github.com/anujith-prabhashaka)
- LinkedIn: (www.linkedin.com/in/anujith-thennakoon)

## License

This project was developed for academic purposes as part of the 6CS007 module.
