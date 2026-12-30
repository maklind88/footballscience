import { individualTrainingSeed } from "../../src/modules/idp/training/library-seed.mjs";
import { applyLibraryChange, createLibraryChange, librarySaveKeys } from "../../src/modules/exercise-library/library-save-protocol.mjs";

// Offline, one-time NCC content import. This generates one atomic statement,
// never connects to a database. Pin the inspected library and verify the
// folder key is absent in both central and compatibility storage first.
export function individualTrainingImport({ revision, valueHash, now }) {
  if (!Number.isSafeInteger(revision) || revision < 1 || !/^[a-f0-9]{64}$/.test(valueHash)) {
    throw new Error("Check the NCC library revision and value hash first.");
  }
  const { exercises, folder } = individualTrainingSeed({ now, importedOnly: true });
  const values = [exercises, [folder]].map((rows, i) => {
    const change = createLibraryChange(librarySaveKeys[i], [], rows, "idp-individual-training");
    const addition = applyLibraryChange([], change);
    if (!addition.ok || addition.value.includes("$batch$") || addition.value.includes("$data$")) {
      throw new Error("Invalid exercise import.");
    }
    return "$data$" + addition.value + "$data$";
  });
  if (exercises.length !== 20 || new Set(folder.exerciseIds).size !== 20) throw new Error("Check station list.");
  return `do $batch$
  declare
    items text := ${values[0]};
    folders text := ${values[1]};
    prior public.platform_app_state_records%rowtype;
    catalog constant text := '${librarySaveKeys[0]}';
    directory constant text := '${librarySaveKeys[1]}';
    previous_folders text;
    matches integer;
    merged text;
    success boolean;
  begin
    select * into strict prior from public.platform_app_state_records
      where organization_id = 'global' and state_key = catalog for update;
    if prior.removed or prior.module_id <> 'exercise-library' or prior.merge_policy <> 'append-preserve-newer'
       or prior.value_hash <> encode(sha256(convert_to(prior.value, 'UTF8')), 'hex')
       or jsonb_typeof(prior.value::jsonb) <> 'array' then
      raise exception 'Unexpected library record';
    end if;
    select value into previous_folders from public.platform_app_state_records
      where organization_id = 'global' and state_key = directory for update;
    select count(distinct x->>'id') into matches from jsonb_array_elements(prior.value::jsonb) x
      where (folders::jsonb->0->'exerciseIds') ? (x->>'id');
    -- An applied batch stays applied even if staff rename, move or archive it.
    if matches = 20 and exists(select from jsonb_array_elements(previous_folders::jsonb) f
      where f->>'id' = folders::jsonb->0->>'id') then return; end if;
    if matches <> 0 or previous_folders is not null or prior.revision <> ${revision}
       or prior.value_hash <> '${valueHash}' or
       exists(select from jsonb_array_elements(prior.value::jsonb) a
              join jsonb_array_elements(items::jsonb) b on lower(trim(a->>'title')) = lower(trim(b->>'title'))) then
      raise exception 'Exercise Library changed or template exists. Review before import.';
    end if;
    if jsonb_array_length(prior.value::jsonb) = 0 then raise exception 'Expected populated library'; end if;
    merged := left(rtrim(prior.value), -1) || ',' || substr(items, 2);
    if merged::jsonb <> (prior.value::jsonb || items::jsonb) then raise exception 'Content mismatch'; end if;
    select applied into success from public.write_platform_app_state_record(
      'global', catalog, prior.module_id, prior.merge_policy, prior.revision, prior.revision + 1,
      merged, false, 'idp-library-import', encode(sha256(convert_to(merged, 'UTF8')), 'hex'), prior.metadata);
    if success is not true then raise exception 'Library conflict'; end if;
    select applied into success from public.write_platform_app_state_record(
      'global', directory, prior.module_id, 'revision-guarded-last-write', 0, 1, folders, false,
      'idp-library-import', encode(sha256(convert_to(folders, 'UTF8')), 'hex'), '{}'::jsonb);
    if success is not true then raise exception 'Folder conflict'; end if;
  end $batch$;`;
}
