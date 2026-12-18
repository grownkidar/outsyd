import 'server-only';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const localDirectory = resolve('.outsyd-local');
let connection: DatabaseSync | undefined;

export function localDb() {
  if (connection) return connection;
  mkdirSync(localDirectory, { recursive: true });
  const database = new DatabaseSync(resolve(localDirectory, 'outsyd.sqlite'));
  database.exec(`
    pragma journal_mode = WAL;
    pragma busy_timeout = 5000;
    create table if not exists profiles (
      privy_did text primary key,
      details text not null,
      avatar text
    );
    create table if not exists profile_home_tours (
      privy_did text primary key references profiles(privy_did),
      seen integer not null default 0
    );
    create trigger if not exists enroll_profile_home_tour after insert on profiles
      begin insert into profile_home_tours (privy_did) values (new.privy_did); end;
    create table if not exists test_tickets (
      id text primary key,
      privy_did text not null references profiles(privy_did),
      tier_id text not null,
      wallet_address text not null,
      contract_address text not null,
      token_id text not null,
      mint_hash text,
      minted_at text,
      created_at text not null,
      unique (privy_did, tier_id)
    );
    create index if not exists test_tickets_tier on test_tickets (tier_id);
    create table if not exists local_ticket_removals (
      privy_did text not null,
      ticket_id text not null,
      primary key (privy_did,ticket_id)
    );
    create table if not exists member_settings (
      privy_did text primary key,
      preferences text not null default '{}',
      read_through text,
      deactivated_at text
    );
    create table if not exists member_event_search_interests (
      privy_did text not null,
      category text not null,
      searched_at text not null,
      primary key (privy_did, category)
    );
    create table if not exists test_collectible_offers (
      id text primary key,
      order_id text not null references test_tickets(id),
      privy_did text not null,
      item_name text not null,
      event_title text not null,
      status text not null default 'pending' check (status in ('pending','accepted','rejected')),
      offered_at text not null,
      responded_at text,
      shipping_name text,
      shipping_address text,
      shipping_city text,
      unique(privy_did,item_name)
    );
  `);
  connection = database;
  return connection;
}
