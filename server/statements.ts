// The statements people accept: the rights statement before any upload or spend, and the per-video consent
// before recasting. Pure text, shared by the Node studio and the Cloudflare Worker.
export const RIGHTS_VERSION = "rights-2026-10-15-v2";
export const RIGHTS_TEXT = [
  "I own, or have permission to use, every picture and song I add here, including the faces, voices and music in them.",
  "Everyone recognisable in my pictures has agreed to appear in a video like this. I will not use anyone's likeness to embarrass, sexualise, deceive or impersonate them, and I will not add pictures of children in any sexual or harmful way.",
  "I understand slop/acc sends my files to its video model provider to make my videos, and that I am responsible for what I upload and for how I use what I make.",
].join("\n\n");
export const RECAST_CONSENT_VERSION = "recast-2026-10-14-v1";
export const RECAST_CONSENT_TEXT = "This video is mine or I have permission to use it, and everyone shown in it agreed to be replaced. Everyone in my new photos agreed to appear in it, and none of them is a public figure I do not have permission from.";
export const AVATAR_CONSENT_VERSION = "avatar-2026-10-16-v1";
export const AVATAR_CONSENT_TEXT = "This photo shows me, someone who agreed to be made into a talking video saying these words, or an invented character. It is not a public figure, and I will not present the video as something a real person actually said without their agreement.";
