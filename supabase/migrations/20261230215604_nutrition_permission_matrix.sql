-- The API checks live membership and the private assignment before any access.
-- These upper role bounds never provision a user.
insert into public.platform_permission_matrix
  (module_id, action, roles, scope, requires_organization_scope, requires_team_scope, description)
values
  ('nutrition', 'read', array['admin','performance'], 'team', true, true, 'Assigned nutrition staff only.'),
  ('nutrition', 'write', array['admin','performance'], 'team', true, true, 'Assigned nutrition staff only.');
