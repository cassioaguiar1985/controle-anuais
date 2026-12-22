-- Controle das Mensais: empresas de lançamento mensal (Fixos), contas de cada empresa e pedidos avulsos.
-- Cada empresa/avulso tem um operador. O operador só vê e altera o que é dele; o administrador vê tudo.
-- Usa as permissões que já existem: ver_empresas, criar_empresas, editar_empresas (exclusão: só administrador).

create table if not exists public.mensais_empresas (
  id bigint generated always as identity primary key,
  ano int not null default extract(year from now())::int,
  ordem int not null default 0,
  operador_id uuid references public.perfis(id) on delete set null,
  empresa text not null,
  atividade text,                 -- ex.: "Construção", "Loja de roupa. Pedir inventário"
  form text,                      -- 1120, 1120S, 1065, 1040...
  tipo text,                      -- C CORP, S CORP, SINGLE MEMBER...
  due_date date,
  inventory boolean not null default false,
  sales_tax boolean not null default false,
  dec_1099 boolean not null default false,
  payroll boolean not null default false,
  personal_tax boolean not null default false,
  sb_loan text,
  annual_report text,
  boi text,
  contatos text,
  extratos text,                  -- como chegam os extratos (e-mail, pedir, acesso online). Não guardar senhas.
  acesso_online boolean not null default false,
  observacoes text,
  proseries text,
  hora_marcada text,
  encerrada boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Situação de cada mês: null = não feito, 'aguardando' = aguardando lançamento, 'lancado' = lançado.
create table if not exists public.mensais_contas (
  id bigint generated always as identity primary key,
  empresa_id bigint not null references public.mensais_empresas(id) on delete cascade,
  ordem int not null default 0,
  conta text not null,            -- ex.: "Chase Chk 2739"
  m1 text, m2 text, m3 text, m4 text, m5 text, m6 text, m7 text, m8 text, m9 text, m10 text, m11 text, m12 text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint mensais_contas_meses check (
    coalesce(m1,'lancado') in ('lancado','aguardando') and coalesce(m2,'lancado') in ('lancado','aguardando') and
    coalesce(m3,'lancado') in ('lancado','aguardando') and coalesce(m4,'lancado') in ('lancado','aguardando') and
    coalesce(m5,'lancado') in ('lancado','aguardando') and coalesce(m6,'lancado') in ('lancado','aguardando') and
    coalesce(m7,'lancado') in ('lancado','aguardando') and coalesce(m8,'lancado') in ('lancado','aguardando') and
    coalesce(m9,'lancado') in ('lancado','aguardando') and coalesce(m10,'lancado') in ('lancado','aguardando') and
    coalesce(m11,'lancado') in ('lancado','aguardando') and coalesce(m12,'lancado') in ('lancado','aguardando'))
);
create index if not exists mensais_contas_empresa on public.mensais_contas(empresa_id);

create table if not exists public.mensais_avulsos (
  id bigint generated always as identity primary key,
  ano int not null default extract(year from now())::int,
  operador_id uuid references public.perfis(id) on delete set null,
  data_pedido date,
  empresa text not null,
  periodo text,                   -- ex.: "JAN - SEPT"
  pedido_por text,
  m1 text, m2 text, m3 text, m4 text, m5 text, m6 text, m7 text, m8 text, m9 text, m10 text, m11 text, m12 text,
  data_inicio date,
  data_conclusao date,
  comentarios text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint mensais_avulsos_meses check (
    coalesce(m1,'lancado') in ('lancado','aguardando') and coalesce(m2,'lancado') in ('lancado','aguardando') and
    coalesce(m3,'lancado') in ('lancado','aguardando') and coalesce(m4,'lancado') in ('lancado','aguardando') and
    coalesce(m5,'lancado') in ('lancado','aguardando') and coalesce(m6,'lancado') in ('lancado','aguardando') and
    coalesce(m7,'lancado') in ('lancado','aguardando') and coalesce(m8,'lancado') in ('lancado','aguardando') and
    coalesce(m9,'lancado') in ('lancado','aguardando') and coalesce(m10,'lancado') in ('lancado','aguardando') and
    coalesce(m11,'lancado') in ('lancado','aguardando') and coalesce(m12,'lancado') in ('lancado','aguardando'))
);

-- Dono da linha: o operador ou o administrador.
create or replace function public.mensal_meu(op uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select public.is_admin() or (op is not null and op = auth.uid() and exists (
    select 1 from public.perfis p where p.id = auth.uid() and p.status = 'aprovado'));
$$;

create or replace function public.mensal_empresa_minha(eid bigint)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.mensais_empresas e where e.id = eid and public.mensal_meu(e.operador_id));
$$;

-- Atualiza atualizado_em e impede que quem não é administrador troque o operador da empresa.
create or replace function public.mensais_regras()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  new.atualizado_em := now();
  if tg_table_name in ('mensais_empresas', 'mensais_avulsos') and not public.is_admin() then
    if tg_op = 'INSERT' and new.operador_id is null then new.operador_id := auth.uid(); end if;
    if tg_op = 'UPDATE' and new.operador_id is distinct from old.operador_id then
      raise exception 'Só o administrador pode trocar o operador.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists mensais_empresas_regras on public.mensais_empresas;
create trigger mensais_empresas_regras before insert or update on public.mensais_empresas for each row execute function public.mensais_regras();
drop trigger if exists mensais_contas_regras on public.mensais_contas;
create trigger mensais_contas_regras before insert or update on public.mensais_contas for each row execute function public.mensais_regras();
drop trigger if exists mensais_avulsos_regras on public.mensais_avulsos;
create trigger mensais_avulsos_regras before insert or update on public.mensais_avulsos for each row execute function public.mensais_regras();

drop trigger if exists log_mensais_empresas on public.mensais_empresas;
create trigger log_mensais_empresas after insert or update or delete on public.mensais_empresas for each row execute function public.registrar_log();
drop trigger if exists log_mensais_contas on public.mensais_contas;
create trigger log_mensais_contas after insert or update or delete on public.mensais_contas for each row execute function public.registrar_log();
drop trigger if exists log_mensais_avulsos on public.mensais_avulsos;
create trigger log_mensais_avulsos after insert or update or delete on public.mensais_avulsos for each row execute function public.registrar_log();

alter table public.mensais_empresas enable row level security;
alter table public.mensais_contas enable row level security;
alter table public.mensais_avulsos enable row level security;

-- Empresas fixas
drop policy if exists mensais_empresas_ver on public.mensais_empresas;
create policy mensais_empresas_ver on public.mensais_empresas for select to authenticated
  using (public.pode('ver_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_empresas_criar on public.mensais_empresas;
create policy mensais_empresas_criar on public.mensais_empresas for insert to authenticated
  with check (public.pode('criar_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_empresas_editar on public.mensais_empresas;
create policy mensais_empresas_editar on public.mensais_empresas for update to authenticated
  using (public.pode('editar_empresas') and public.mensal_meu(operador_id))
  with check (public.pode('editar_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_empresas_excluir on public.mensais_empresas;
create policy mensais_empresas_excluir on public.mensais_empresas for delete to authenticated
  using ((select public.is_admin()));

-- Contas seguem a empresa
drop policy if exists mensais_contas_ver on public.mensais_contas;
create policy mensais_contas_ver on public.mensais_contas for select to authenticated
  using (public.pode('ver_empresas') and public.mensal_empresa_minha(empresa_id));
drop policy if exists mensais_contas_criar on public.mensais_contas;
create policy mensais_contas_criar on public.mensais_contas for insert to authenticated
  with check (public.pode('editar_empresas') and public.mensal_empresa_minha(empresa_id));
drop policy if exists mensais_contas_editar on public.mensais_contas;
create policy mensais_contas_editar on public.mensais_contas for update to authenticated
  using (public.pode('editar_empresas') and public.mensal_empresa_minha(empresa_id))
  with check (public.pode('editar_empresas') and public.mensal_empresa_minha(empresa_id));
drop policy if exists mensais_contas_excluir on public.mensais_contas;
create policy mensais_contas_excluir on public.mensais_contas for delete to authenticated
  using (public.pode('editar_empresas') and public.mensal_empresa_minha(empresa_id));

-- Avulsos
drop policy if exists mensais_avulsos_ver on public.mensais_avulsos;
create policy mensais_avulsos_ver on public.mensais_avulsos for select to authenticated
  using (public.pode('ver_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_avulsos_criar on public.mensais_avulsos;
create policy mensais_avulsos_criar on public.mensais_avulsos for insert to authenticated
  with check (public.pode('criar_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_avulsos_editar on public.mensais_avulsos;
create policy mensais_avulsos_editar on public.mensais_avulsos for update to authenticated
  using (public.pode('editar_empresas') and public.mensal_meu(operador_id))
  with check (public.pode('editar_empresas') and public.mensal_meu(operador_id));
drop policy if exists mensais_avulsos_excluir on public.mensais_avulsos;
create policy mensais_avulsos_excluir on public.mensais_avulsos for delete to authenticated
  using ((select public.is_admin()));

grant select, insert, update, delete on public.mensais_empresas, public.mensais_contas, public.mensais_avulsos to authenticated;
revoke all on public.mensais_empresas, public.mensais_contas, public.mensais_avulsos from anon;

-- As funções só são usadas pelas regras do próprio banco: ninguém de fora chama direto.
revoke execute on function public.mensais_regras() from public, anon, authenticated;
revoke execute on function public.mensal_meu(uuid) from public, anon;
revoke execute on function public.mensal_empresa_minha(bigint) from public, anon;
grant execute on function public.mensal_meu(uuid) to authenticated;
grant execute on function public.mensal_empresa_minha(bigint) to authenticated;
