import { withLambda } from '@netlify/aws-lambda-compat';
import legacyHandler from '../lambda-handlers/student-bookings.js';

export default withLambda(legacyHandler.handler);
