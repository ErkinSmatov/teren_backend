// Решение планирования 3: users.name, иначе «Пациент №N»; почту и телефон
// врачу как имя не показывать (81-SECURITY). Сигнатура намеренно принимает
// только имя и порядковый номер. N — позиция пациента среди связей врача по
// времени создания связи, начиная с 1 (считает серверная выборка).
export function patientDisplayName(
  name: string | undefined | null,
  ordinal: number
): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  return `Пациент №${ordinal}`;
}
