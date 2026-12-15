-- Omon Omon POS — Migration 003: Employee Profile & Task Details on Users
-- Menambahkan detail profil karyawan, jabatan, jadwal kerja, dan uraian tugas pada tabel users.

SET NAMES utf8mb4;

ALTER TABLE users
  ADD COLUMN employee_code VARCHAR(32) NULL AFTER id,
  ADD COLUMN phone VARCHAR(40) NULL AFTER email,
  ADD COLUMN job_title VARCHAR(100) NULL AFTER phone,
  ADD COLUMN department VARCHAR(80) NULL AFTER job_title,
  ADD COLUMN work_schedule VARCHAR(120) NULL AFTER department,
  ADD COLUMN employment_status VARCHAR(24) NOT NULL DEFAULT 'TETAP' AFTER work_schedule,
  ADD COLUMN hire_date DATE NULL AFTER employment_status,
  ADD COLUMN address VARCHAR(255) NULL AFTER hire_date,
  ADD COLUMN duty_summary VARCHAR(500) NULL AFTER address,
  ADD COLUMN notes TEXT NULL AFTER duty_summary,
  ADD UNIQUE KEY uq_users_employee_code (employee_code),
  ADD CONSTRAINT chk_users_employment_status CHECK (employment_status IN ('TETAP', 'KONTRAK', 'PARUH_WAKTU', 'MAGANG'));
