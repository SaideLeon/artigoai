-- =============================================================================
-- 25. Expansão BYOK para modelos Gemini (Texto, Imagem Nano Banana, TTS, Transcrição)
--     e escopo explícito de imagens ('system' vs 'gemini')
-- =============================================================================

alter table if exists public.user_api_keys
  add column if not exists image_model_override text,
  add column if not exists audio_model_override text,
  add column if not exists transcribe_model_override text;

alter table if exists public.user_api_key_preferences
  add column if not exists preferred_audio_provider text not null default 'auto';

alter table if exists public.user_api_key_preferences
  drop constraint if exists user_api_key_preferences_preferred_image_provider_check;

alter table if exists public.user_api_key_preferences
  add constraint user_api_key_preferences_preferred_image_provider_check
  check (preferred_image_provider in ('auto', 'system', 'gemini', 'nvidia', 'openai'));

alter table if exists public.user_api_key_preferences
  drop constraint if exists user_api_key_preferences_preferred_audio_provider_check;

alter table if exists public.user_api_key_preferences
  add constraint user_api_key_preferences_preferred_audio_provider_check
  check (preferred_audio_provider in ('auto', 'system', 'gemini', 'groq', 'openai'));
