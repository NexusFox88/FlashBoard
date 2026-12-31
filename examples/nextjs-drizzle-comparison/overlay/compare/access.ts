import { getUser, getTeamForUser } from "../lib/db/queries";
export async function authorize() {
  const user = await getUser();
  if (!user) return null;
  const team = await getTeamForUser();
  if (
    !team?.teamMembers.some((m) => m.userId === user.id && m.teamId === team.id)
  )
    return null;
  return { team_id: team.id, user_id: user.id };
}
