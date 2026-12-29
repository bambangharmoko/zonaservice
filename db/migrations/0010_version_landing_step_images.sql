-- Cache-bust updated workflow illustrations (formerly served from same .jpg URLs).
UPDATE public.cms_landing_items
SET image_url = CASE image_url
  WHEN '/images/landing/step-realtime.jpg' THEN '/images/landing/step-realtime-v2.jpg'
  WHEN '/images/landing/step-warranty.jpg' THEN '/images/landing/step-warranty-v2.jpg'
  WHEN '/images/landing/step-ai.jpg' THEN '/images/landing/step-ai-v2.jpg'
  ELSE image_url
END
WHERE section = 'workflow_card'
  AND image_url IN (
    '/images/landing/step-realtime.jpg',
    '/images/landing/step-warranty.jpg',
    '/images/landing/step-ai.jpg'
  );
