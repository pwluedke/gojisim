/** #601: Discord's frame parameters, present only when Discord loaded the page as an Activity. */
export function inActivity(search: string = window.location.search): boolean {
  const q = new URLSearchParams(search);
  return q.has("frame_id") && q.has("instance_id");
}
