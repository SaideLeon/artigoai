-- Ohona: adicionar Replicate como provedor BYOK exclusivo para geração de imagens.
-- Executar depois de supabase/23_user_api_keys.sql.
alter table public.user_api_keys
  drop constraint if exists user_api_keys_provider_check;
alter table public.user_api_keys
  add constraint user_api_keys_provider_check check (
    provider in ('gemini','anthropic','openai','nvidia','openrouter','groq','replicate','custom')
  );

alter table public.user_api_key_preferences
  drop constraint if exists user_api_key_preferences_preferred_image_provider_check;
alter table public.user_api_key_preferences
  add constraint user_api_key_preferences_preferred_image_provider_check check (
    preferred_image_provider in ('auto','system','gemini','nvidia','openai','replicate')
  );
