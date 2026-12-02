export const OPEN_CITIZEN_CHAT_EVENT = 'malaz:open-citizen-chat';

export function openCitizenChat() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CITIZEN_CHAT_EVENT));
  }
}
