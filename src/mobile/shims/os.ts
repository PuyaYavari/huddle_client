// node:os on the phone.
export const platform = () => "android";
export const homedir = () => "/huddle";
export const tmpdir = () => "/tmp";
export const hostname = () => "phone";
export const userInfo = () => ({ username: "phone" });
export const EOL = "\n";
export default { platform, homedir, tmpdir, hostname, userInfo, EOL };
