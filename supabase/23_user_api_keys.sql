-- =============================================================================
-- 23. Chaves de API Próprias do Utilizador (BYOK - Opcional, cifradas no servidor)
-- =============================================================================
-- Sem policies RLS: apenas o servidor (service_role) lê e grava nestas tabelas.
-- O navegador nunca recebe as chaves descriptografadas nem o ciphertext.

create table if not exists public.user_api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (
    provider in (
      'gemini',
      'anthropic',
      'openai',
      'nvidia',
      'openrouter',
      'groq',
      'custom'
    )
  ),
  api_key_enc text not null,
  key_hint text not null,
  model_override text,
  image_model_override text,
  audio_model_override text,
  transcribe_model_override text,
  base_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create index if not exists idx_user_api_keys_user_id
  on public.user_api_keys (user_id);

alter table public.user_api_keys enable row level security;

create table if not exists public.user_api_key_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  use_custom_keys boolean not null default true,
  preferred_text_provider text not null default 'auto' check (
    preferred_text_provider in (
      'auto',
      'gemini',
      'anthropic',
      'openai',
      'nvidia',
      'openrouter',
      'groq',
      'custom'
    )
  ),
  preferred_image_provider text not null default 'auto' check (
    preferred_image_provider in ('auto', 'system', 'gemini', 'nvidia', 'openai')
  ),
  preferred_audio_provider text not null default 'auto' check (
    preferred_audio_provider in ('auto', 'system', 'gemini', 'groq', 'openai')
  ),
  updated_at timestamptz not null default now()
);

alter table public.user_api_key_preferences enable row level security;
