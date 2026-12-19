import { forwardTradeRequest, type TradeContext } from "../../../../lib/trading-relay";

export const onRequest = (context: TradeContext) => forwardTradeRequest(context, "market-agent");
