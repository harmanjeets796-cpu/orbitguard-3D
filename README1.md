# OrbitGuard-3D

**Interactive 3D Planetary & Orbital Hazard Monitoring System**

OrbitGuard-3D is a spatial telemetry and planetary defense visualization platform built with **React**, **Three.js (`@react-three/fiber` / `@react-three/drei`)**, and **PostgreSQL**. It renders orbital trajectories around a custom-shaded 3D Earth—tracking active payloads, orbital debris, and Near-Earth Objects (NEOs)—paired with live **NASA NeoWs** telemetry and a normalized `3NF` relational database schema.

## Key Features

* **3D Orbital Visualization:** Custom GLSL Earth shader (day/night city lights, ocean sun glint, normal relief, dual parallax cloud layers, and atmospheric scattering) rendering hero objects (**ISS**, **Hubble**, **Cosmos 1408 Debris**, **Apophis**, **Bennu**) alongside **10,000 GPU-instanced orbital bodies**.
* **Live NASA NeoWs Telemetry:** Fetches real-time close-approach dates, absolute magnitude ($H$), diameter estimates, velocity, miss distance, PHA class, and Sentry monitoring status with cached fallback and direct links to **NASA JPL SBDB** and **N2YO**.
* **Filtering & Timeline Simulation:** Filter objects by category (`satellite`, `debris`, `asteroid`), hazard tier (`HIGH`, `MODERATE`, `LOW`, `NOMINAL`), orbital zone (`LEO`, `MEO/GEO`, `Deep NEO`), miss distance, and size, or scrub a 30-day orbital simulation at `1×`, `3×`, or `8×` speed.
* **Normalized PostgreSQL Schema (`3NF`):** Uses an Enhanced Entity-Relationship (EER) **Supertype/Subtype** model with `CHECK` constraints, `UNIQUE` NORAD indexing, `ON DELETE CASCADE` / `ON DELETE SET NULL` integrity, time-series orbital elements, and hazard assessments.

## Tech Stack

* **Frontend:** React, Three.js, `@react-three/fiber`, `@react-three/drei`, GLSL Shaders, Vite
* **Database:** PostgreSQL (`DDL`, `3NF` Supertype/Subtype Schema, B-Tree Indexes)
* **External Data:** NASA NeoWs REST API

## Database Schema (`hazard_monitoring_schema.sql`)

| Table | Purpose | Key Constraints |
| :--- | :--- | :--- |
| `data_source` | Upstream feed registry | `source_id` (`PK`), `ingestion_frequency_minutes` |
| `ingestion_audit_log` | Raw payload parse & rejection audit log | `log_id` (`PK`), `source_id` (`FK ON DELETE SET NULL`) |
| `space_object` | **Supertype** catalog of tracked bodies | `object_id` (`PK`), `norad_id` (`UNIQUE`), `object_kind` (`CHECK`) |
| `neo_attributes` | **Subtype (1:1)** for asteroids / NEOs | `object_id` (`PK, FK ON DELETE CASCADE`), `risk_level` (`CHECK`) |
| `artificial_object_attributes` | **Subtype (1:1)** for payloads & debris | `object_id` (`PK, FK ON DELETE CASCADE`), `launch_date`, `decay_status` |
| `orbital_elements` | **Time-series (1:N)** orbital snapshots | `element_id` (`PK`), `object_id` (`FK ON DELETE CASCADE`) |
| `hazard_assessment` | **History (1:N)** risk & kinetic energy logs | `assessment_id` (`PK`), `object_id` (`FK ON DELETE CASCADE`), `evaluated_risk` (`CHECK`) |

## Hazard & Kinetic Energy Model

NEO kinetic energy in **Megatons of TNT** (`kinetic_energy_megatons`) is calculated from mean diameter $d$ ($\rho = 2,600\text{ kg/m}^3$) and approach velocity $v$:

$$V = \frac{4}{3}\pi \left(\frac{d}{2}\right)^3, \quad m = \rho V, \quad \text{KE}_{\text{MT}} = \frac{\frac{1}{2}mv^2}{4.184 \times 10^{15}}$$

Assessments are graded into `LOW`, `MODERATE`, `ELEVATED`, or `HIGH` based on Sentry status, PHA criteria, miss distance, and kinetic energy yield.

## Quick Start

1. **Load PostgreSQL Schema:**
   ```bash
   createdb neo_data
   psql -d neo_data -f hazard_monitoring_schema.sql
   ```
2. **Configure & Run Frontend:**
   ```bash
   npm install
   echo "VITE_NASA_API_KEY=DEMO_KEY" > .env
   npm run dev
   ```