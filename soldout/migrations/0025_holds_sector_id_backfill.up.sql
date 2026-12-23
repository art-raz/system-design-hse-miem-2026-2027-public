-- 0025 (HW1, V2): одноразовое заполнение sector_id у существующих hold'ов
UPDATE holds h SET sector_id = s.sector_id FROM seats s WHERE s.id = h.seat_id AND h.sector_id IS NULL
