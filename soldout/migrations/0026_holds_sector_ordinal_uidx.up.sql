-- 0026 (HW1, V2): порядковый номер уникален среди живых hold'ов сектора. Гарантия в БД и индекс для поиска номера.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS holds_sector_ordinal_uidx ON holds (event_id, sector_id, ordinal) WHERE status IN ('active', 'confirmed') AND ordinal IS NOT NULL
