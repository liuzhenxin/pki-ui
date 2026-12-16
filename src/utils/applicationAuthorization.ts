import type { ApplicationAuthorizationContext } from '@/api/system/applicationAuthorization';

export const usernameFormatError = (value: string) => {
  if (!value) return '用户名不能为空';
  if (value.length > 30) return '用户名不能超过30个字符';
  if (/[^A-Za-z0-9]/.test(value)) return '只能输入英文字母和数字';
  if (!/[A-Za-z]/.test(value)) return '至少包含一个英文字母';
  return '';
};

export const userPasswordLengthMessage = '密码长度应为 6～30 个字符';
export const validUserPasswordLength = (value: string) => value.length >= 6 && value.length <= 30;

export const allowedCreateDepartments = (context: ApplicationAuthorizationContext, roleIds: string[]) => {
  if (
    context.mode !== 'ENFORCE' ||
    !context.actions.includes('CREATE_USER') ||
    roleIds.length === 0 ||
    (!context.multiRoleEnabled && roleIds.length !== 1) ||
    new Set(roleIds).size !== roleIds.length
  )
    return [];
  const departments = [...new Set(context.createCandidates.map((item) => item.departmentId))];
  return departments.filter((departmentId) =>
    roleIds.every((roleId) => context.createCandidates.some((item) => item.roleId === roleId && item.departmentId === departmentId))
  );
};

export const canSubmitUserAction = (
  context: ApplicationAuthorizationContext | undefined,
  action: string,
  roleIds: string[] = [],
  departmentId?: string
) => {
  if (!context || context.mode !== 'ENFORCE' || !context.actions.includes(action)) return false;
  if (action === 'CREATE_USER') return allowedCreateDepartments(context, roleIds).includes(departmentId ?? '');
  if (action === 'ASSIGN_ROLES')
    return (
      context.roleChangeEnabled &&
      roleIds.length > 0 &&
      (context.multiRoleEnabled || roleIds.length === 1) &&
      new Set(roleIds).size === roleIds.length &&
      roleIds.every((id) => context.assignableRoleIds.includes(id))
    );
  return true;
};
