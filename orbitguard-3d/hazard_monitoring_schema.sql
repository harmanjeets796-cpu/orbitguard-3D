CREATE TABLE data_source (
    source_id SERIAL PRIMARY KEY,
    source_name VARCHAR(100) NOT NULL,
    endpoint_url VARCHAR(255),
    ingestion_frequency_minutes INT DEFAULT 60,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE ingestion_audit_log (
    log_id SERIAL PRIMARY KEY,
    source_id INT REFERENCES data_source(source_id) ON DELETE SET NULL,
    payload_raw TEXT NOT NULL,
    parsed_successfully BOOLEAN DEFAULT FALSE,
    rejection_reason VARCHAR(255),
    ingested_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Supertype Table for Tracked Space Objects
CREATE TABLE space_object (
    object_id VARCHAR(50) PRIMARY KEY,
    object_name VARCHAR(150) NOT NULL,
    norad_id VARCHAR(20) UNIQUE,
    object_kind VARCHAR(30) CHECK (object_kind IN ('satellite', 'debris', 'asteroid')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Subtype Table: Near-Earth Objects (Asteroids)
CREATE TABLE neo_attributes (
    object_id VARCHAR(50) PRIMARY KEY REFERENCES space_object(object_id) ON DELETE CASCADE,
    absolute_magnitude_h DECIMAL(5,2),
    estimated_diameter_min_m DECIMAL(8,2),
    estimated_diameter_max_m DECIMAL(8,2),
    relative_velocity_km_s DECIMAL(8,2),
    miss_distance_km BIGINT,
    impact_probability_score DECIMAL(5,4),
    risk_level VARCHAR(20) CHECK (risk_level IN ('LOW', 'MODERATE', 'ELEVATED', 'HIGH'))
);

-- Subtype Table: Artificial Payloads & Debris
CREATE TABLE artificial_object_attributes (
    object_id VARCHAR(50) PRIMARY KEY REFERENCES space_object(object_id) ON DELETE CASCADE,
    payload_type VARCHAR(50),
    country_operator VARCHAR(100),
    launch_date DATE,
    decay_status VARCHAR(100)
);

-- Time-Series Orbital Elements (Normalized to avoid redundancy)
CREATE TABLE orbital_elements (
    element_id SERIAL PRIMARY KEY,
    object_id VARCHAR(50) REFERENCES space_object(object_id) ON DELETE CASCADE,
    epoch_days DECIMAL(10,4),
    semi_major_axis_km DECIMAL(12,4),
    inclination_deg DECIMAL(6,2),
    orbital_radius DECIMAL(8,4),
    recorded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Automated Risk Assessment Table
CREATE TABLE hazard_assessment (
    assessment_id SERIAL PRIMARY KEY,
    object_id VARCHAR(50) REFERENCES space_object(object_id) ON DELETE CASCADE,
    evaluated_risk VARCHAR(20) CHECK (evaluated_risk IN ('LOW', 'MODERATE', 'ELEVATED', 'HIGH')),
    kinetic_energy_megatons DECIMAL(12,4),
    recommendation_notes TEXT,
    assessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);