/**
 * Тестовые входы, которые не требуют настоящих писем и SMS.
 * Ими пользуются автотесты и ревьюеры магазинов приложений.
 */
const testingConfig = {
  /** Общий тестовый аккаунт для провайдера "password". */
  testEmail: "terenaitesting@test.test",
  testPassword: "test-password-123",
  /** Номер ревьюера App Store: вход без отправки и проверки кода. */
  reviewerPhone: "+77630000000",
} as const;

export default testingConfig;
