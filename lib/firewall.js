const fs = require('fs');
const { execFileSync } = require('child_process');

class FirewallDetector {
  checkStatus(port = 5000, platform = process.platform) {
    const result = {
      platform,
      detected: false,
      type: null,
      blocked: false,
      portAllowed: false,
      mdnsAllowed: false,
      warning: null,
      remedyCommand: null
    };

    if (platform === 'linux') {
      return this._checkLinuxUfw(port, result);
    }
    if (platform === 'win32') {
      return this._checkWindowsFirewall(port, result);
    }
    if (platform === 'darwin') {
      return this._checkMacosFirewall(port, result);
    }

    return result;
  }

  _checkLinuxUfw(port, result) {
    try {
      if (fs.existsSync('/etc/ufw/ufw.conf')) {
        const ufwConf = fs.readFileSync('/etc/ufw/ufw.conf', 'utf-8');
        if (/ENABLED\s*=\s*yes/i.test(ufwConf)) {
          result.detected = true;
          result.type = 'ufw';

          let inputPolicy = 'DROP';
          if (fs.existsSync('/etc/default/ufw')) {
            const defaultUfw = fs.readFileSync('/etc/default/ufw', 'utf-8');
            const match = defaultUfw.match(/DEFAULT_INPUT_POLICY\s*=\s*["']?(\w+)["']?/i);
            if (match) inputPolicy = match[1].toUpperCase();
          }

          let userRules = '';
          if (fs.existsSync('/etc/ufw/user.rules')) {
            userRules = fs.readFileSync('/etc/ufw/user.rules', 'utf-8');
          }

          const portPattern = new RegExp(`--dport\\s+${port}\\b`, 'i');
          const portAllowed = portPattern.test(userRules);
          result.portAllowed = portAllowed;

          const mdnsPattern = /--dport\s+5353\b/i;
          const mdnsAllowed = mdnsPattern.test(userRules);
          result.mdnsAllowed = mdnsAllowed;

          if (inputPolicy === 'DROP' || inputPolicy === 'REJECT') {
            if (!portAllowed) {
              result.blocked = true;
              result.warning = `UFW firewall is active with DEFAULT_INPUT_POLICY="${inputPolicy}", and port ${port} is NOT allowed. Other devices on your LAN cannot connect until port ${port} is opened.`;
              result.remedyCommand = `sudo ufw allow ${port}/tcp comment "Argus Web UI" && sudo ufw allow 5353/udp comment "mDNS ZeroConf"`;
            } else if (!mdnsAllowed) {
              result.warning = `UFW firewall is active and mDNS (UDP 5353) is NOT allowed. Hostname argus.local will not resolve from other devices on your LAN.`;
              result.remedyCommand = `sudo ufw allow 5353/udp comment "mDNS ZeroConf"`;
            }
          }
          return result;
        }
      }
    } catch {
      // Silently ignore permission/filesystem errors
    }
    return result;
  }

  _checkWindowsFirewall(port, result) {
    try {
      const out = execFileSync('netsh', ['advfirewall', 'show', 'currentprofile', 'state'], {
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'ignore']
      }).toString();

      if (/State\s+ON/i.test(out)) {
        result.detected = true;
        result.type = 'windows-defender';
        result.warning = `Windows Defender Firewall is active. If viewers cannot connect on port ${port}, click "Allow access" on the Private Networks prompt or allow Argus in Windows Defender Firewall.`;
      }
    } catch {
      // Ignore if netsh is unavailable
    }
    return result;
  }

  _checkMacosFirewall(port, result) {
    try {
      const out = execFileSync(
        '/usr/libexec/ApplicationFirewall/socketfilterfw',
        ['--getglobalstate'],
        { timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }
      ).toString();

      if (/enabled/i.test(out)) {
        result.detected = true;
        result.type = 'macos-firewall';
        result.warning = `macOS Firewall is enabled. If prompted, allow incoming connections for Argus under System Settings -> Network -> Firewall (port ${port}).`;
      }
    } catch {
      // Ignore if socketfilterfw is unavailable
    }
    return result;
  }
}

const firewallDetector = new FirewallDetector();

module.exports = {
  FirewallDetector,
  firewallDetector
};
