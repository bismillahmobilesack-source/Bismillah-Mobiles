-- Bismilah Mobiles — Auto-create public.profiles row on new auth.users signup
-- Ensures customers get CUSTOMER profile automatically and bismillahmobilesack@gmail.com gets OWNER.

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role public.user_role := 'CUSTOMER'::public.user_role;
  v_name text;
  v_phone text;
begin
  if lower(coalesce(new.email, '')) = 'bismillahmobilesack@gmail.com' then
    v_role := 'OWNER'::public.user_role;
  end if;

  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    case when v_role = 'OWNER' then 'Sadham Ussain' else split_part(coalesce(new.email, 'Customer'), '@', 1) end
  );

  v_phone := coalesce(
    nullif(trim(new.raw_user_meta_data->>'phone'), ''),
    case when v_role = 'OWNER' then '8838269366' else null end
  );

  insert into public.profiles (id, role, full_name, phone, mfa_enforced)
  values (new.id, v_role, v_name, v_phone, v_role = 'OWNER')
  on conflict (id) do update
  set role = case when excluded.role = 'OWNER' then 'OWNER'::public.user_role else public.profiles.role end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();
