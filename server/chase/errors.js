export class ChaseError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ChaseError';
    this.code = code;
  }
}
