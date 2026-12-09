import { withLambda } from '@netlify/aws-lambda-compat';
import 'firebase-admin';
import 'agora-access-token';
import legacyHandler from '../lambda-handlers/calling-token.js';

export default withLambda(legacyHandler.handler);
