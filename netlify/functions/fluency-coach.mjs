import { withLambda } from '@netlify/aws-lambda-compat';
import 'firebase-admin';
import legacyHandler from '../lambda-handlers/fluency-coach.js';

export default withLambda(legacyHandler.handler);
