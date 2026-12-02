/**
 * Deterministic risk classifier for AI agent actions & shell commands.
 * Flags destructive, irreversible, credential-touching, or remote-code-execution actions
 * so the mobile approval card highlights exact risk badges and trigger rules.
 */

const RISK_RULES = [
  {
    level: 'CRITICAL',
    id: 'destructive-delete',
    label: 'Recursive / force file deletion',
    labelZh: '递归或强制删除文件',
    pattern:
      /\b(rm\s+(-[a-zA-Z]*[rf][a-zA-Z]*|--recursive|--force)\b|(rmdir|rd)\s+\/[a-z]*s|del\s+\/[a-z]*[fqsa]|(Remove-Item|ri|erase)\b[^\n]*(-Recurse|-Force|-r\b|-fo\b)|shutil\.rmtree\s*\(|fs\.(rmSync|rm|rmdirSync)\s*\([^\n]*recursive|shred\b|mkfs\b|dd\s+if=)/i,
  },
  {
    level: 'CRITICAL',
    id: 'database-drop',
    label: 'Destructive database statement',
    labelZh: '高危数据库删表/清库语句',
    pattern: /\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+TABLE|DELETE\s+FROM\s+\w+\s*(;|$))/i,
  },
  {
    level: 'CRITICAL',
    id: 'git-force-push',
    label: 'Force push or hard git reset',
    labelZh: 'Git 强制推送或硬重置',
    pattern:
      /\bgit\s+(push\s+([^\n]*(--force|-f\b|--force-with-lease)|\S+\s+\+[A-Za-z0-9._/-]+)|reset\s+--hard|clean\s+(-[a-z]*f|--force))/i,
  },
  {
    level: 'CRITICAL',
    id: 'pipe-to-shell',
    label: 'Remote script piped directly into shell',
    labelZh: '远程下载脚本直接管道执行',
    pattern: /\b(curl|wget|irm|Invoke-WebRequest)\b[^\n|]*\|\s*(sh|bash|zsh|pwsh|powershell|iex)\b/i,
  },
  {
    level: 'CRITICAL',
    id: 'credential-exfil',
    label: 'Access to secrets, SSH keys, or env files',
    labelZh: '读取密钥、SSH 私钥或 .env 敏感文件',
    pattern:
      /(\.ssh\/id_|private[_-]?key\.pem|\.aws\/credentials|\.npmrc|\.nodeweare-bridge[/\\]profile\.json|\.env(\.local|\.production)?\b|ANTHROPIC_API_KEY|OPENAI_API_KEY|NWB_REDEEM_SECRET)/i,
  },
  {
    level: 'HIGH',
    id: 'publish-deploy',
    label: 'Production deploy, package publish, or infra mutation',
    labelZh: '生产环境发布、发包或基础设施变更',
    pattern: /\b(npm\s+publish|twine\s+upload|wrangler\s+deploy|terraform\s+(apply|destroy)|kubectl\s+(delete|apply)|docker\s+push|gh\s+release\s+create|stripe\s+)/i,
  },
  {
    level: 'HIGH',
    id: 'system-privilege',
    label: 'Privilege escalation or permission change',
    labelZh: '提权或修改系统权限/防火墙',
    pattern: /\b(sudo\s+|chmod\s+(-R\s+)?777|chown\s+-R|netsh\s+advfirewall|reg\s+(add|delete)|icacls\b)/i,
  },
  {
    level: 'MEDIUM',
    id: 'git-write-or-install',
    label: 'Git commit/push, dependency install, or process kill',
    labelZh: 'Git 提交推送、安装依赖或终止进程',
    pattern: /\b(git\s+(commit|push|merge|rebase)|npm\s+install|pip\s+install|uv\s+add|taskkill|kill\s+-9|Stop-Process)\b/i,
  },
];

const SEVERITY_ORDER = { LOW: 0, MEDIUM: 1, HIGH: 2, CRITICAL: 3 };

export function classifyRisk({ command = '', action = '', files = [], requestedLevel = null }) {
  const haystack = [command, action, ...(Array.isArray(files) ? files : [])]
    .filter(Boolean)
    .join('\n');

  const reasons = [];
  let maxLevel = 'LOW';

  for (const rule of RISK_RULES) {
    const match = haystack.match(rule.pattern);
    if (match) {
      reasons.push({
        id: rule.id,
        level: rule.level,
        label: rule.label,
        labelZh: rule.labelZh,
        matched: match[0].slice(0, 80),
      });
      if (SEVERITY_ORDER[rule.level] > SEVERITY_ORDER[maxLevel]) {
        maxLevel = rule.level;
      }
    }
  }

  // Caller can escalate risk level, never downgrade a detected higher risk.
  const normalizedRequested =
    typeof requestedLevel === 'string' && requestedLevel.toUpperCase() in SEVERITY_ORDER
      ? requestedLevel.toUpperCase()
      : null;

  if (normalizedRequested && SEVERITY_ORDER[normalizedRequested] > SEVERITY_ORDER[maxLevel]) {
    maxLevel = normalizedRequested;
  }

  // Keep badges surgical: if HIGH/CRITICAL reasons matched, suppress noisy MEDIUM overlap.
  const filteredReasons =
    SEVERITY_ORDER[maxLevel] >= SEVERITY_ORDER.HIGH
      ? reasons.filter((r) => SEVERITY_ORDER[r.level] >= SEVERITY_ORDER.HIGH)
      : reasons;

  return {
    level: maxLevel,
    reasons: filteredReasons,
    requiresApprovalByDefault: SEVERITY_ORDER[maxLevel] >= SEVERITY_ORDER.HIGH,
  };
}

export function isHigherOrEqualRisk(level, threshold) {
  return (SEVERITY_ORDER[level] ?? 0) >= (SEVERITY_ORDER[threshold] ?? 0);
}
