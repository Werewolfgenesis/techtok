// Published versions stay frozen. A follow-up added later lives in card_links.
export const followUpCardId = `
  COALESCE(
    v.follow_up_card_id,
    (
      SELECT l.child_card_id
      FROM card_links l
      WHERE l.parent_card_id = c.id AND l.kind = 'follow_up'
      ORDER BY l.created_at
      LIMIT 1
    )
  )
`;
