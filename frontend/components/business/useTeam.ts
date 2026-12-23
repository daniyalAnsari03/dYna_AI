"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Change, Team } from "@/lib/business";
import { businessErrorMessage, getChanges, getTeam } from "@/lib/businessApi";

/** The people and open invites of the business; read again after each change. */
export function useTeam(withChanges = false) {
  const [team, setTeam] = useState<Team | null>(null);
  const [changes, setChanges] = useState<{ total: number; rows: Change[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

  const refresh = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    try {
      const [people, latest] = await Promise.all([getTeam(), withChanges ? getChanges(0) : null]);
      if (mine !== turn.current) return;
      setTeam(people);
      setChanges(latest);
      setError(null);
    } catch (reason) {
      if (mine === turn.current) setError(businessErrorMessage(reason));
    }
  }, [withChanges]);

  useEffect(() => {
    // somebody may join while the owner looks at another window
    const onFocus = () => void refresh();
    onFocus();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      turn.current += 1;
    };
  }, [refresh]);

  const more = async () => {
    if (changes === null) return;
    const mine = turn.current;
    try {
      const next = await getChanges(changes.rows.length);
      if (mine !== turn.current) return;
      const seen = new Set(changes.rows.map((row) => row.id));
      setChanges({ total: next.total, rows: [...changes.rows, ...next.rows.filter((row) => !seen.has(row.id))] });
    } catch (reason) {
      setError(businessErrorMessage(reason));
    }
  };

  return { team, changes, error, refresh, more };
}
