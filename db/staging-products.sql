-- Staging only. Apply migrations and supabase/seed.sql first.
-- These fixtures use the existing public catalogue and create no auth accounts.
BEGIN;
SET LOCAL search_path = public, pg_temp;

INSERT INTO sellers (id, name, city, about)
VALUES ('staging-sample-store', '[SAMPLE] Staging Store', 'Lusaka', 'Fictional store for staging rehearsals.')
ON CONFLICT (id) DO NOTHING;

WITH samples (department, subcategory, title, price, quantity, alt) AS (
  VALUES
    ('tech', 'audio', 'Portable Bluetooth Speaker', 279, 4, 'Navy woven speaker with a teal carry loop'),
    ('computers', 'peripherals', 'Wireless Keyboard and Mouse Set', 399, 16, 'White compact keyboard and matching mouse'),
    ('smarthome', 'plugs', 'Wi-Fi Smart Plug', 249, 17, 'White Type G smart plug with a teal indicator'),
    ('tv', 'streaming', 'TV Streaming Box', 649, 18, 'Black streaming box with a handheld remote'),
    ('games', 'controllers', 'Wired Game Controller', 329, 19, 'Teal wired controller with dual thumbsticks'),
    ('womens', 'handbags', 'Structured Top-Handle Handbag', 350, 20, 'Burgundy structured handbag'),
    ('mens', 'shoes', 'Suede Slip-On Loafers', 480, 21, 'Pair of brown suede loafers'),
    ('girls', 'clothing', 'Kids'' Hooded Raincoat', 220, 4, 'Lavender raincoat with a hood'),
    ('boys', 'shoes', 'Kids'' Everyday Trainers', 260, 15, 'Pair of navy trainers with lime accents'),
    ('salaula', 'womens', 'Pre-Owned Denim Jacket', 180, 2, 'Blue denim jacket with lightly worn seams'),
    ('beauty', 'personal', 'Unscented Body Lotion', 115, 17, 'Amber pump bottle of body lotion'),
    ('luggage', 'carry-on', 'Hard-Shell Carry-On Suitcase', 895, 18, 'Upright teal hard-shell suitcase'),
    ('home', 'kitchen', 'Ceramic Mixing Bowl Set', 285, 19, 'Stacked cream ceramic mixing bowls'),
    ('hardware', 'measuring', '5 m Tape Measure', 95, 20, 'Yellow and black retractable tape measure'),
    ('solar', 'lights', 'Portable Solar Lantern', 325, 4, 'Portable lantern with an integrated solar panel'),
    ('arts', 'painting', 'Six-Pan Watercolour Set', 95, 22, 'Watercolour paint pans with a brush'),
    ('baby', 'feeding', 'Silicone Feeding Bowl and Spoon', 120, 15, 'Mint silicone bowl with a matching spoon'),
    ('health', 'household', 'Microfibre Cleaning Cloth Pair', 55, 16, 'Two teal microfibre cleaning cloths'),
    ('pets', 'dogs', 'Slow Feeder Dog Bowl', 145, 17, 'Green dog bowl with raised feeding ridges'),
    ('toys', 'building', 'Wooden Building Blocks', 210, 18, 'Assorted colourful wooden building blocks'),
    ('sports', 'fitness', 'Exercise Mat with Carry Strap', 230, 19, 'Rolled blue exercise mat with a carry strap'),
    ('auto', 'electronics', 'Dual USB Car Charger', 90, 4, 'Black dual USB vehicle charger'),
    ('business', 'packaging', 'Desktop Packing Tape Dispenser', 165, 21, 'Teal tape dispenser with a roll of clear tape'),
    ('agri', 'irrigation', 'Drip Irrigation Starter Kit', 340, 22, 'Coiled black drip tubing and fittings'),
    ('office', 'paper', 'A5 Kraft Notebook Set', 75, 15, 'Three kraft-cover A5 notebooks'),
    ('essentials', 'staples', 'White Rice, 1 kg', 42, 16, 'Sealed clear bag of white rice')
)
INSERT INTO products (
  id, title, department_id, subcategory_id, seller_id, price_zmw, stock_qty, stock_status,
  status, image, alt, description, condition, condition_notes
)
SELECT
  'staging-sample-' || department, '[SAMPLE] ' || title, department, subcategory,
  'staging-sample-store', price, quantity, CASE WHEN quantity <= 4 THEN 'low' ELSE 'in' END,
  'active', 'assets/products/demo/staging/' || department || '.webp', alt,
  alt || '. Fictional listing for staging rehearsals.',
  CASE WHEN department = 'salaula' THEN 'used' ELSE 'new' END::item_condition,
  CASE WHEN department = 'salaula' THEN 'Light wear at the seams.' END
FROM samples
-- Rehearsal orders and seller edits must keep their effects on subsequent loads.
ON CONFLICT (id) DO NOTHING;

COMMIT;
