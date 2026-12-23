-- 0024 (HW1, V2): сектор hold'а хранится в самой строке, чтобы номера сектора читались по индексу без обхода seats.
ALTER TABLE holds ADD COLUMN sector_id uuid
