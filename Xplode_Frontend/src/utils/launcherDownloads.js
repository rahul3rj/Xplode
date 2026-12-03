export const launcherVersion = "2.0.0";

const releaseDownloadBase = `https://github.com/rahul3rj/Xplode/releases/download/v${launcherVersion}/Xplode.Launcher_${launcherVersion}`;

export const windowsBuilds = [
  { id: "windows-x64-exe", arch: "x64", format: ".exe", label: "Setup installer", url: `${releaseDownloadBase}_x64-setup.exe` },
  { id: "windows-x64-msi", arch: "x64", format: ".msi", label: "Windows Installer package", url: `${releaseDownloadBase}_x64_en-US.msi` },
  { id: "windows-x86-exe", arch: "x86", format: ".exe", label: "Setup installer", url: `${releaseDownloadBase}_x86-setup.exe` },
  { id: "windows-x86-msi", arch: "x86", format: ".msi", label: "Windows Installer package", url: `${releaseDownloadBase}_x86_en-US.msi` },
];

export const linuxBuilds = [
  { id: "linux-x64-appimage", arch: "x64", format: ".AppImage", label: "Portable build", url: `${releaseDownloadBase}_amd64.AppImage` },
  { id: "linux-x64-deb", arch: "x64", format: ".deb", label: "Debian and Ubuntu package", url: `${releaseDownloadBase}_amd64.deb` },
];

export async function recommendLauncherDownload(browser) {
  const { userAgent = "", userAgentData } = browser;
  const platform = userAgentData?.platform || userAgent;

  if (userAgentData?.mobile || /Android|CrOS|iPhone|iPad|Windows Phone/i.test(userAgent)) return null;

  const os = /Windows/i.test(platform) ? "Windows" : /Linux/i.test(platform) ? "Linux" : null;
  if (!os) return null;

  const hints = await userAgentData?.getHighEntropyValues?.(["architecture", "bitness", "wow64"])
    .catch(() => null);
  const arch = hints?.architecture || userAgent;
  if (/\b(?:arm\w*|aarch64|riscv\w*|ppc\w*|s390x|mips\w*)\b/i.test(arch)) {
    return { os, message: "There’s no native build listed for this processor." };
  }

  if (os === "Windows") {
    if ((hints?.bitness === "32" && hints.wow64 === false) || /\bi[3-6]86\b/i.test(userAgent)) {
      if (hints?.bitness !== "64" && !hints?.wow64) {
        return { os, buildId: "windows-x86-exe", message: "Setup installer for 32-bit Windows." };
      }
    }
    if (hints?.bitness === "64" || hints?.wow64 || /Win64|WOW64|x86_64|\bx64\b/i.test(userAgent)) {
      return { os, buildId: "windows-x64-exe", message: "Setup installer for 64-bit Windows." };
    }
    return { os, message: "Choose x64 for 64-bit Windows or x86 for 32-bit Windows." };
  }

  if (hints?.bitness === "32" || /\bi[3-6]86\b/i.test(userAgent)) {
    return { os, message: "Linux packages are available for 64-bit PCs." };
  }
  return /Debian|Ubuntu/i.test(userAgent)
    ? { os, buildId: "linux-x64-deb", message: "Install using your Debian or Ubuntu package manager." }
    : { os, buildId: "linux-x64-appimage", message: "Portable build for 64-bit Linux. For Debian or Ubuntu, you can also choose the .deb package." };
}
