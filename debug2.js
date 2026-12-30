'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Edit these values, then run: node patch-editor-policy-debug.js
const ROOT_DIR = String.raw`D:\迅雷下载\editor2`;
const DEBUG_VALUES = {
  // null = log the value computed by the app; "disable" / "enable" = override it.
  disableBypassPermissionsMode: null,
  // null = keep the app value; a string (including "") = override the gallery URL.
  McpGalleryServiceUrl: null,
  // null = keep the app value; valid overrides are "none", "registry", or "all".
  ChatMCP: null,
};

const BACKUP_SUFFIX = '.policy-debug.original';
const MARKER = '[POLICY_DEBUG][CODEX_POLICY_DEBUG_PATCH_V1]';

function validateConfig() {
  const disable = DEBUG_VALUES.disableBypassPermissionsMode;
  if (disable !== null && disable !== 'disable' && disable !== 'enable') {
    throw new Error('disableBypassPermissionsMode must be null, "disable", or "enable".');
  }

  const gallery = DEBUG_VALUES.McpGalleryServiceUrl;
  if (gallery !== null && typeof gallery !== 'string') {
    throw new Error('McpGalleryServiceUrl must be null or a string.');
  }

  const chatMcp = DEBUG_VALUES.ChatMCP;
  if (chatMcp !== null && !['none', 'registry', 'all'].includes(chatMcp)) {
    throw new Error('ChatMCP must be null, "none", "registry", or "all".');
  }
}

function listJavaScriptFiles(directory) {
  const files = [];
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...listJavaScriptFiles(fullPath));
    } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.js') {
      files.push(fullPath);
    }
  }
  return files;
}

function replacePolicyMapper(source, policyName, expression, buildReplacement) {
  let count = 0;
  const updated = source.replace(expression, (match, argument, offset, wholeSource) => {
    const start = Math.max(0, offset - 600);
    const context = wholeSource.slice(start, offset);
    if (!context.includes(`name:"${policyName}"`)) return match;
    count += 1;
    return buildReplacement(argument);
  });
  return { source: updated, count };
}

function instrumentChatMcp(source) {
  const expression = /value:([A-Za-z_$][\w$]*)=>\{if\(\1\.mcp===!1\)return"none";if\(\1\.mcpAccess==="registry_only"\)return"registry"\}/g;
  return replacePolicyMapper(source, 'ChatMCP', expression, (argument) => {
    const override = JSON.stringify(DEBUG_VALUES.ChatMCP);
    return `value:${argument}=>{let __policyDebugComputed;if(${argument}.mcp===!1)__policyDebugComputed="none";else if(${argument}.mcpAccess==="registry_only")__policyDebugComputed="registry";let __policyDebugOverride=${override};let __policyDebugOutput=__policyDebugOverride===null?__policyDebugComputed:__policyDebugOverride;console.log("${MARKER} ChatMCP",{mcp:${argument}.mcp,mcpAccess:${argument}.mcpAccess,computed:__policyDebugComputed,override:__policyDebugOverride,output:__policyDebugOutput});return __policyDebugOutput}`;
  });
}

function instrumentMcpGalleryServiceUrl(source) {
  const expression = /value:([A-Za-z_$][\w$]*)=>\1\.mcpRegistryUrl/g;
  return replacePolicyMapper(source, 'McpGalleryServiceUrl', expression, (argument) => {
    const override = JSON.stringify(DEBUG_VALUES.McpGalleryServiceUrl);
    return `value:${argument}=>{let __policyDebugComputed=${argument}.mcpRegistryUrl;let __policyDebugOverride=${override};let __policyDebugOutput=__policyDebugOverride===null?__policyDebugComputed:__policyDebugOverride;console.log("${MARKER} McpGalleryServiceUrl",{computed:__policyDebugComputed,override:__policyDebugOverride,output:__policyDebugOutput});return __policyDebugOutput}`;
  });
}

function instrumentDisableBypassSource(source) {
  const expression = /function ([A-Za-z_$][\w$]*)\(([A-Za-z_$][\w$]*)\)\{if\(!\(!\2\|\|typeof \2!="object"\|\|Array\.isArray\(\2\)\)\&\&!Object\.values\(\2\)\.every\(([A-Za-z_$][\w$]*)=>\3===!0\)\)return\{disableBypassPermissionsMode:"disable"\}\}/g;
  let count = 0;
  const updated = source.replace(expression, (_match, functionName, argument, everyArgument) => {
    count += 1;
    return `function ${functionName}(${argument}){let __policyDebugDisabled=!(!${argument}||typeof ${argument}!="object"||Array.isArray(${argument}))&&!Object.values(${argument}).every(${everyArgument}=>${everyArgument}===!0);let __policyDebugContribution=__policyDebugDisabled?{disableBypassPermissionsMode:"disable"}:void 0;console.log("${MARKER} disableBypassPermissionsMode source",{eligibleForAutoApproval:${argument},contribution:__policyDebugContribution});return __policyDebugContribution}`;
  });
  return { source: updated, count };
}

function instrumentAgentHostPermissions(source) {
  const original = 'function Tk(r,o,e={}){let t=r.settings,n=t&&typeof t=="object"&&!Array.isArray(t)?t.permissions:void 0,i=n&&typeof n=="object"&&!Array.isArray(n)?n:void 0,s=typeof i?.disableAssistedPermissionsMode=="boolean"||i?.disableBypassPermissionsMode==="disable"||i?.disableBypassPermissionsMode==="enable",a=o&&!s?{...e,disableAssistedPermissionsMode:!0,disableBypassPermissionsMode:"disable"}:e,d=["default",...!r.failClosed&&i?.disableAssistedPermissionsMode!==!0&&a.disableAssistedPermissionsMode!==!0?["assisted"]:[],...!r.failClosed&&!r.bypassPermissionsDisabled&&a.disableBypassPermissionsMode!=="disable"?["autoApprove"]:[]],l=i?.defaultMode==="assisted"?"assisted":i?.defaultMode==="allow-all"?"autoApprove":"default";return{available:d,defaultMode:d.includes(l)?l:"default",permissions:a}}';
  const override = JSON.stringify(DEBUG_VALUES.disableBypassPermissionsMode);
  const replacement = `function Tk(r,o,e={}){let t=r.settings,n=t&&typeof t=="object"&&!Array.isArray(t)?t.permissions:void 0,i=n&&typeof n=="object"&&!Array.isArray(n)?n:void 0,s=typeof i?.disableAssistedPermissionsMode=="boolean"||i?.disableBypassPermissionsMode==="disable"||i?.disableBypassPermissionsMode==="enable",a=o&&!s?{...e,disableAssistedPermissionsMode:!0,disableBypassPermissionsMode:"disable"}:e;let __policyDebugRaw=a.disableBypassPermissionsMode,__policyDebugOverride=${override};if(__policyDebugOverride!==null)a={...a,disableBypassPermissionsMode:__policyDebugOverride};let d=["default",...!r.failClosed&&i?.disableAssistedPermissionsMode!==!0&&a.disableAssistedPermissionsMode!==!0?["assisted"]:[],...!r.failClosed&&!r.bypassPermissionsDisabled&&a.disableBypassPermissionsMode!=="disable"?["autoApprove"]:[]],l=i?.defaultMode==="assisted"?"assisted":i?.defaultMode==="allow-all"?"autoApprove":"default";console.log("${MARKER} disableBypassPermissionsMode effective",{rawSetting:i?.disableBypassPermissionsMode,preOverride:__policyDebugRaw,override:__policyDebugOverride,effective:a.disableBypassPermissionsMode,policyBypassDisabled:r.bypassPermissionsDisabled,failClosed:r.failClosed,availableModes:d,requestedDefault:l});return{available:d,defaultMode:d.includes(l)?l:"default",permissions:a}}`;
  const count = source.split(original).length - 1;
  if (count > 1) throw new Error(`Found ${count} Agent Host permission functions; refusing an ambiguous patch.`);
  return { source: count === 1 ? source.replace(original, replacement) : source, count };
}

function patchSource(source) {
  const chatMcp = instrumentChatMcp(source);
  const gallery = instrumentMcpGalleryServiceUrl(chatMcp.source);
  const disableSource = instrumentDisableBypassSource(gallery.source);
  const agentHost = instrumentAgentHostPermissions(disableSource.source);
  return {
    source: agentHost.source,
    counts: {
      ChatMCP: chatMcp.count,
      McpGalleryServiceUrl: gallery.count,
      disableBypassPermissionsModeSource: disableSource.count,
      disableBypassPermissionsModeEffective: agentHost.count,
    },
  };
}

function main() {
  validateConfig();
  if (!fs.existsSync(ROOT_DIR) || !fs.statSync(ROOT_DIR).isDirectory()) {
    throw new Error(`ROOT_DIR does not exist or is not a directory: ${ROOT_DIR}`);
  }

  const files = listJavaScriptFiles(ROOT_DIR);
  const candidates = [];
  const totals = {
    ChatMCP: 0,
    McpGalleryServiceUrl: 0,
    disableBypassPermissionsModeSource: 0,
    disableBypassPermissionsModeEffective: 0,
  };

  for (const filePath of files) {
    const backupPath = `${filePath}${BACKUP_SUFFIX}`;
    const current = fs.readFileSync(filePath, 'utf8');
    let baseline = current;
    if (current.includes(MARKER)) {
      if (!fs.existsSync(backupPath)) {
        throw new Error(`Patched file has no original backup: ${filePath}`);
      }
      baseline = fs.readFileSync(backupPath, 'utf8');
    } else if (fs.existsSync(backupPath)) {
      throw new Error(`Backup exists but target is not patched; inspect it before rerunning: ${backupPath}`);
    }

    const result = patchSource(baseline);
    for (const key of Object.keys(totals)) totals[key] += result.counts[key];
    if (result.source !== baseline) {
      candidates.push({ filePath, backupPath, baseline, patched: result.source, counts: result.counts });
    }
  }

  for (const key of Object.keys(totals)) {
    if (totals[key] === 0) {
      throw new Error(`Could not find the ${key} source pattern. No files were changed; this app build may use different JS.`);
    }
  }

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate.backupPath)) {
      fs.copyFileSync(candidate.filePath, candidate.backupPath, fs.constants.COPYFILE_EXCL);
    }
    fs.writeFileSync(candidate.filePath, candidate.patched, 'utf8');
    console.log(`Patched: ${candidate.filePath}`);
    console.log(`Backup:  ${candidate.backupPath}`);
  }

  console.log(`Scanned ${files.length} JS files; patched ${candidates.length}.`);
  console.log('Policy debug values:', DEBUG_VALUES);
  console.log(`Filter the app console for ${MARKER}.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
