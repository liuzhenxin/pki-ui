<template>
          <p>
            <code>${employeeName}</code> 姓名 · <code>${domainAccount}</code> 域账号 · <code>${email}</code> 员工邮箱 ·
            <code>${serialNumber}</code> 证书序列号 · <code>${departmentName}</code> 部门 · <code>${jobName}</code> 岗位 ·
            <code>${certTypeName}</code> 证书类型 · <code>${notBefore}</code> 生效时间 · <code>${notAfter}</code> 到期时间 ·
            <code>${currentDate}</code> 当天日期（yyyyMMdd，例如20261209） · <code>${password}</code> 证书密码
          </p>
          <p>兼容历史变量 <code>{domain_account}</code>、<code>{redomain_account}</code>（域账号）、
            <code>{remail}</code>（员工邮箱）、<code>{password}</code>（证书密码）。在证书包名称中使用密码变量会暴露密码。</p>
</template>
