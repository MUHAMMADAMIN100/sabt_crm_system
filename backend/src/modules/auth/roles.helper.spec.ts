import { UserRole } from '../users/user.entity';
import { assignableRole, PRODUCTION_ROLES, RETIRED_ROLES } from './roles.helper';

/** «Монтажёр-дизайнер» (18.11.2026): роль designer слита с video_editor и
 *  больше не назначается — что бы ни пришло в форме или API, пишем video_editor. */
describe('assignableRole — упразднённые роли', () => {
  it('designer → video_editor', () => {
    expect(RETIRED_ROLES).toEqual({ designer: 'video_editor' });
    expect(assignableRole('designer')).toBe('video_editor');
    expect(assignableRole(UserRole.DESIGNER)).toBe(UserRole.VIDEO_EDITOR);
  });

  it('действующие роли и «снять» — как есть', () => {
    expect(assignableRole('video_editor')).toBe('video_editor');
    expect(assignableRole('videographer')).toBe('videographer');
    expect(assignableRole('')).toBe('');
    expect(assignableRole(null)).toBeNull();
    expect(assignableRole(undefined)).toBeUndefined();
    // Ключи прототипа объекта ролью не считаются.
    expect(assignableRole('constructor')).toBe('constructor');
  });

  it('производство — монтажёр-дизайнер, без отдельного дизайнера', () => {
    expect(PRODUCTION_ROLES).toContain(UserRole.VIDEO_EDITOR);
    expect(PRODUCTION_ROLES).not.toContain(UserRole.DESIGNER);
  });
});
