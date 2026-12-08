//! Agenda de sincronização: quando cada fonte deve ser consultada de novo.
//! Regra única do adiamento progressivo; o agendador (Fase 9) a usa diretamente.

/// Primeiro adiamento após uma falha.
const FIRST_RETRY_MINUTES: i64 = 15;
/// Teto do adiamento progressivo: 24 h.
const MAX_RETRY_MINUTES: i64 = 24 * 60;

/// Minutos até a próxima tentativa.
/// - Sem falhas: o intervalo configurado da fonte.
/// - Com falhas: 15 min, 30 min, 1 h, 2 h… até 24 h (sem estourar com muitas falhas).
pub fn next_delay_minutes(interval_minutes: i64, consecutive_failures: u32) -> i64 {
    if consecutive_failures == 0 {
        return interval_minutes.max(15);
    }
    let exp = (consecutive_failures - 1).min(16); // 15 × 2^16 já passa de 24 h
    (FIRST_RETRY_MINUTES << exp).min(MAX_RETRY_MINUTES)
}

/// SQL que grava a próxima sincronização a partir de agora (parâmetros: minutos, id da fonte).
pub const SET_NEXT_SYNC_SQL: &str = "UPDATE data_sources
     SET next_sync_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || ?1 || ' minutes')
     WHERE id = ?2";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_interval_without_failures() {
        assert_eq!(next_delay_minutes(60, 0), 60);
        assert_eq!(next_delay_minutes(1440, 0), 1440);
    }

    #[test]
    fn never_below_minimum_interval() {
        assert_eq!(next_delay_minutes(1, 0), 15);
    }

    #[test]
    fn backs_off_exponentially() {
        assert_eq!(next_delay_minutes(1440, 1), 15);
        assert_eq!(next_delay_minutes(1440, 2), 30);
        assert_eq!(next_delay_minutes(1440, 3), 60);
    }

    #[test]
    fn caps_at_24h_and_does_not_overflow() {
        assert_eq!(next_delay_minutes(1440, 20), 1440);
        assert_eq!(next_delay_minutes(1440, u32::MAX), 1440);
    }
}
