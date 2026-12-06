-- Reklama e'loni turi: 'barter' (mahsulot yoki xizmat evaziga) yoki 'money' (pul to'lanadi).
-- value ustuni: barterda mahsulot qiymati, pullikda bitta blogerga to'lov (so'm). Eski e'lonlar — barter.
ALTER TABLE campaigns ADD COLUMN deal_type TEXT NOT NULL DEFAULT 'barter';
